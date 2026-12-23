import { ready, deliver } from "./notifications";
import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  Get,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from "@nestjs/common";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { parse, ticketMessages, ticketReply } from "./app.controller";
import { AdminGuard, SessionGuard } from "./auth";
import { Database } from "./database";
import { checkProxy, normalizeProxy } from "./proxy-check";

const pageSize = 25;
const pageNumber = z.coerce.number().int().min(1).max(100000).default(1);
const ticketFilters = {
  waiting: "t.status='open' AND NOT t.last_from_admin",
  answered: "t.status='open' AND t.last_from_admin",
  closed: "t.status='closed'",
  all: "true",
};
const ticketFilter = z.enum(["waiting", "answered", "closed", "all"]).default("all");
const ticketIds = z.array(z.uuid()).min(1).max(pageSize);
const proxyColumns =
  "id, url, enabled, checked_at, check_ok, check_error, created_at";
const settings = z.strictObject({
  proxy_attempts: z.number().int().min(1).max(5),
  provider_timeout_seconds: z.number().int().min(3).max(30),
  channel_check_seconds: z.number().int().min(5).max(120),
});

@Controller("api/admin")
@UseGuards(SessionGuard, AdminGuard)
export class AdminController {
  constructor(private db: Database) {}

  @Get("notifications")
  async notifications() {
    const {rows}=await this.db.pool.query("SELECT * FROM notification_settings ORDER BY kind");
    return {ready, settings:Object.fromEntries(rows.map(({kind,discord,email})=>[kind,{discord,email}]))};
  }

  @Patch("notifications")
  async toggleNotification(@Body() body:unknown) {
    const {kind,medium,enabled}=parse(z.strictObject({
      kind:z.enum(["purchase","renewal","refund","test"]),
      medium:z.enum(["discord","email"]),enabled:z.boolean(),
    }),body);
    if (enabled && !ready[medium]) throw new BadRequestException("Configure this destination first.");
    // The column name comes only from the strict enum above.
    await this.db.pool.query(`UPDATE notification_settings SET ${medium}=$1 WHERE kind=$2`,[enabled,kind]);
    if (!enabled) await this.db.pool.query(
      "DELETE FROM notification_queue WHERE kind=$1 AND medium=$2 AND sent_at IS NULL",[kind,medium]);
    return this.notifications();
  }

  @Post("notifications/test")
  async testNotification(@Body() body:unknown) {
    const {medium}=parse(z.strictObject({medium:z.enum(["discord","email"])}),body);
    try {
      await deliver(medium,"Test notification · Your alerts are connected.");
      return {ok:true};
    } catch {
      throw new BadRequestException("Delivery failed. Check the destination and server configuration.");
    }
  }

  @Get("settings")
  async settings() {
    const result = await this.db.pool.query(
      "SELECT proxy_attempts, provider_timeout_seconds, channel_check_seconds, updated_at FROM app_settings WHERE id='worker'",
    );
    return result.rows[0];
  }

  @Patch("settings")
  async saveSettings(@Body() body: unknown) {
    const values = parse(settings, body);
    const result = await this.db.pool.query(
      `UPDATE app_settings SET proxy_attempts=$1, provider_timeout_seconds=$2,
       channel_check_seconds=$3, updated_at=now() WHERE id='worker'
       RETURNING proxy_attempts, provider_timeout_seconds, channel_check_seconds, updated_at`,
      [
        values.proxy_attempts,
        values.provider_timeout_seconds,
        values.channel_check_seconds,
      ],
    );
    return result.rows[0];
  }

  @Get("proxies")
  async proxies() {
    const result = await this.db.pool.query(
      `SELECT ${proxyColumns} FROM proxies ORDER BY created_at, id`,
    );
    return { items: result.rows };
  }

  @Post("proxies")
  async addProxy(@Body() body: unknown) {
    const { url } = parse(
      z.strictObject({ url: z.string().trim().min(1).max(500) }),
      body,
    );
    let normalized: string;
    try {
      normalized = normalizeProxy(url);
    } catch (error) {
      throw new BadRequestException((error as Error).message);
    }
    try {
      const result = await this.db.pool.query(
        `INSERT INTO proxies(id,url) VALUES($1,$2) RETURNING ${proxyColumns}`,
        [randomUUID(), normalized],
      );
      return result.rows[0];
    } catch (error: any) {
      if (error.code === "23505")
        throw new ConflictException("This proxy is already on the list.");
      throw error;
    }
  }

  @Patch("proxies/:id")
  async setProxy(@Param("id") rawId: string, @Body() body: unknown) {
    const id = parse(z.uuid(), rawId);
    const { enabled } = parse(z.strictObject({ enabled: z.boolean() }), body);
    const result = await this.db.pool.query(
      `UPDATE proxies SET enabled=$2 WHERE id=$1 RETURNING ${proxyColumns}`,
      [id, enabled],
    );
    if (!result.rowCount) throw new NotFoundException("Proxy not found.");
    return result.rows[0];
  }

  @Delete("proxies/:id")
  async deleteProxy(@Param("id") rawId: string) {
    const id = parse(z.uuid(), rawId);
    const result = await this.db.pool.query(
      "DELETE FROM proxies WHERE id=$1",
      [id],
    );
    if (!result.rowCount) throw new NotFoundException("Proxy not found.");
    return { ok: true };
  }

  @Post("proxies/:id/check")
  async checkProxyRoute(@Param("id") rawId: string) {
    const id = parse(z.uuid(), rawId);
    const found = await this.db.pool.query(
      "SELECT url FROM proxies WHERE id=$1",
      [id],
    );
    if (!found.rowCount) throw new NotFoundException("Proxy not found.");
    const result = await checkProxy(found.rows[0].url);
    const saved = await this.db.pool.query(
      `UPDATE proxies SET checked_at=now(), check_ok=$2, check_error=$3
       WHERE id=$1 RETURNING ${proxyColumns}`,
      [id, result.ok, result.ok ? null : result.detail],
    );
    return saved.rows[0];
  }

  @Get("users")
  users(@Query("page") page: unknown) {
    return this.list(page, `SELECT u.id, u.email, u.display_name, u.is_admin, u.created_at, a.plan_id, a.test_access,
      CASE WHEN a.expires_at>now() THEN 'Active' WHEN a.id IS NULL THEN 'No plan' ELSE 'Expired' END AS access_status
      FROM users u LEFT JOIN LATERAL (
        SELECT id,plan_id,expires_at,test_access FROM subscriptions WHERE user_id=u.id
        ORDER BY (expires_at>now()) DESC,test_access,(plan_id!='trial') DESC,created_at DESC LIMIT 1
      ) a ON true ORDER BY u.created_at DESC, u.id DESC`);
  }

  @Get("subscriptions")
  subscriptions(@Query("page") page: unknown) {
    return this.list(page, `SELECT s.id, s.channel, s.plan_id, s.test_access, s.target_viewers, s.desired_state,
      s.expires_at, u.email, CASE WHEN s.expires_at <= now() THEN 'expired'
        WHEN s.desired_state='paused' THEN 'paused'
        WHEN s.runtime_at IS NULL OR s.runtime_at < now()-interval '15 seconds' THEN 'worker_offline'
        ELSE s.status END AS status
      FROM subscriptions s JOIN users u ON u.id=s.user_id ORDER BY s.created_at DESC, s.id DESC`);
  }

  @Patch("subscriptions/:id")
  async setSubscription(@Param("id") rawId: string, @Body() body: unknown) {
    const id = parse(z.uuid(), rawId);
    const { desiredState } = parse(
      z.strictObject({ desiredState: z.enum(["paused", "running"]) }),
      body,
    );
    const result = await this.db.pool.query(
      `WITH previous AS (
        SELECT id, desired_state FROM subscriptions WHERE id=$1 AND expires_at>now() FOR UPDATE
      ), updated AS (
        UPDATE subscriptions s SET desired_state=$2, updated_at=now()
        FROM previous p WHERE s.id=p.id AND p.desired_state<>$2 RETURNING s.id
      ), logged AS (
        INSERT INTO events(subscription_id, message) SELECT id, $3 FROM updated
      )
      SELECT id FROM previous`,
      [id, desiredState, desiredState === "paused"
        ? "Viewer engine paused by an administrator."
        : "Viewer engine start requested by an administrator."],
    );
    if (!result.rowCount) throw new NotFoundException("Active subscription not found.");
    return { ok: true };
  }

  @Get("tickets")
  async tickets(@Query() query: Record<string, unknown>) {
    const status = parse(ticketFilter, query.status);
    const search = parse(z.string().trim().max(200).default(""), query.q);
    const match = `($1='' OR strpos(lower(concat_ws(' ', t.subject, u.email, u.display_name, t.message)), lower($1))>0)`;
    const [page, counts] = await Promise.all([
      // Longest-waiting customers first; everything else by latest activity.
      this.list(query.page, `SELECT t.id, t.subject, t.status, t.last_from_admin, t.created_at, t.updated_at,
          u.email, u.display_name, coalesce((SELECT m.message FROM ticket_messages m
            WHERE m.ticket_id=t.id ORDER BY m.id DESC LIMIT 1), t.message) AS preview
        FROM tickets t JOIN users u ON u.id=t.user_id
        WHERE ${match} AND ${ticketFilters[status]}
        ORDER BY ${status === "waiting" ? "t.updated_at" : "t.updated_at DESC"}, t.id`, [search]),
      this.db.pool.query(`SELECT ${Object.entries(ticketFilters)
        .map(([key, where]) => `(count(*) FILTER (WHERE ${where}))::int AS "${key}"`).join(", ")}
        FROM tickets t JOIN users u ON u.id=t.user_id WHERE ${match}`, [search]),
    ]);
    return { ...page, counts: counts.rows[0] };
  }

  @Get("tickets/:id")
  async ticket(@Param("id") rawId: string) {
    const id = parse(z.uuid(), rawId);
    const result = await this.db.pool.query(
      `SELECT t.id, t.subject, t.status, t.last_from_admin, t.created_at, t.updated_at,
        u.email, u.display_name, s.channel, s.plan_id, s.expires_at
      FROM tickets t JOIN users u ON u.id=t.user_id
      LEFT JOIN LATERAL (SELECT channel, plan_id, expires_at FROM subscriptions
        WHERE user_id=u.id ORDER BY (expires_at>now()) DESC,test_access,(plan_id!='trial') DESC,created_at DESC LIMIT 1) s ON true
      WHERE t.id=$1`,
      [id],
    );
    if (!result.rowCount) throw new NotFoundException("Ticket not found.");
    return { ...result.rows[0], messages: await ticketMessages(this.db, id) };
  }

  @Post("tickets/reply")
  async replyTickets(@Body() body: unknown) {
    const { ids, message, close } = parse(
      z.strictObject({ ids: ticketIds, message: ticketReply, close: z.boolean() }),
      body,
    );
    const result = await this.db.pool.query(
      `WITH replied AS (
        UPDATE tickets SET status=$3, last_from_admin=true, user_unread=true, updated_at=now()
        WHERE id=ANY($1::uuid[]) RETURNING id
      )
      INSERT INTO ticket_messages(ticket_id, from_admin, message) SELECT id, true, $2 FROM replied`,
      [ids, message, close ? "closed" : "open"],
    );
    if (!result.rowCount) throw new NotFoundException("Ticket not found.");
    return { updated: result.rowCount };
  }

  @Patch("tickets")
  async setTickets(@Body() body: unknown) {
    const { ids, status } = parse(
      z.strictObject({ ids: ticketIds, status: z.enum(["open", "closed"]) }),
      body,
    );
    const result = await this.db.pool.query(
      "UPDATE tickets SET status=$2 WHERE id=ANY($1::uuid[])",
      [ids, status],
    );
    if (!result.rowCount) throw new NotFoundException("Ticket not found.");
    return { updated: result.rowCount };
  }

  private async list(rawPage: unknown, query: string, values: unknown[] = []) {
    const page = parse(pageNumber, rawPage);
    const result = await this.db.pool.query(`${query} LIMIT $${values.length + 1} OFFSET $${values.length + 2}`, [
      ...values,
      pageSize + 1,
      (page - 1) * pageSize,
    ]);
    return { items: result.rows.slice(0, pageSize), hasMore: result.rows.length > pageSize };
  }
}
