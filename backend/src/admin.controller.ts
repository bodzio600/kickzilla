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
import { parse } from "./app.controller";
import { AdminGuard, SessionGuard } from "./auth";
import { Database } from "./database";
import { checkProxy, normalizeProxy } from "./proxy-check";

const pageSize = 25;
const pageNumber = z.coerce.number().int().min(1).max(100000).default(1);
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
    return this.list(page, `SELECT id, email, display_name, is_admin, created_at
      FROM users ORDER BY created_at DESC, id DESC`);
  }

  @Get("subscriptions")
  subscriptions(@Query("page") page: unknown) {
    return this.list(page, `SELECT s.id, s.channel, s.plan_id, s.target_viewers, s.desired_state,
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
  tickets(@Query("page") page: unknown) {
    return this.list(page, `SELECT t.id, t.subject, t.message, t.status, t.created_at, u.email
      FROM tickets t JOIN users u ON u.id=t.user_id
      ORDER BY (t.status='open') DESC, t.created_at DESC, t.id DESC`);
  }

  @Patch("tickets/:id")
  async setTicket(@Param("id") rawId: string, @Body() body: unknown) {
    const id = parse(z.uuid(), rawId);
    const { status } = parse(z.strictObject({ status: z.enum(["open", "closed"]) }), body);
    const result = await this.db.pool.query(
      "UPDATE tickets SET status=$2 WHERE id=$1",
      [id, status],
    );
    if (!result.rowCount) throw new NotFoundException("Ticket not found.");
    return { ok: true };
  }

  private async list(rawPage: unknown, query: string) {
    const page = parse(pageNumber, rawPage);
    const result = await this.db.pool.query(`${query} LIMIT $1 OFFSET $2`, [
      pageSize + 1,
      (page - 1) * pageSize,
    ]);
    return { items: result.rows.slice(0, pageSize), hasMore: result.rows.length > pageSize };
  }
}
