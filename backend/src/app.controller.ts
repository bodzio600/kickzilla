import { payments } from "./payment-config";
import { checkChannel, kickChannel, kickClips, workerChannel } from "./kick";
import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpException,
  NotFoundException,
  Param, Query,
  Patch,
  Post,
  Req,
  Res,

  UseGuards,
} from "@nestjs/common";
import { Response } from "express";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { Database } from "./database";
import {
  AuthRequest,
  SessionGuard,
  digest,
  hashPassword,
  issueSession,
  sessionToken,
  verifyPassword,
} from "./auth";
import { plans, availability } from "./catalog";
import { confirmEmails, requireMail, sendLink } from "./mail";
const channel = z
  .string()
  .trim()
  .toLowerCase()
  .regex(
    /^[a-z0-9_][a-z0-9_-]{1,24}$/,
    "Use a Kick channel name, without a URL.",
  );
const email = z
  .email()
  .max(254)
  .transform((v) => v.toLowerCase());
const linkToken = z.string().regex(/^[a-f0-9]{64}$/, "This link is incomplete. Open it again from the email.");
const password = z.string().min(12, "Use at least 12 characters.").max(128);
export function parse<T>(schema: z.ZodType<T>, data: unknown): T {
  const r = schema.safeParse(data);
  if (!r.success)
    throw new BadRequestException(
      r.error.issues[0]?.message || "Invalid request.",
    );
  return r.data;
}
export const ticketReply = z.string().trim().min(1, "Write a message first.").max(4000);
export async function ticketMessages(db: Database, id: string) {
  // The opening message lives on the ticket itself; replies follow it.
  const result = await db.pool.query(
    `SELECT '0' AS id, false AS from_admin, message, created_at FROM tickets WHERE id=$1
     UNION ALL
     SELECT * FROM (SELECT id::text, from_admin, message, created_at
       FROM ticket_messages WHERE ticket_id=$1 ORDER BY ticket_messages.id) replies`,
    [id],
  );
  return result.rows;
}
@Controller("api")
export class AppController {
  constructor(private db: Database) {}
  // Process only: a database outage must not get a working API restarted.
  @Get("live") live() {
    return { status: "ok" };
  }
  @Get("health") async health() {
    await this.db.pool.query("SELECT 1");
    return { status: "ok", service: "kickzilla-api" };
  }
  @Get("plans") catalog() {
    return {
      plans,
      trial: { viewers: 20, minutes: 30 },
      availability,
      currency: "USD",
    };
  }
  @Get("status") async status() {
    const r = await this.db.pool.query(
      "SELECT last_seen, last_seen>now()-interval '15 seconds' AS online,version FROM worker_runtime WHERE id='main'",
    );
    return {
      api: "operational",
      database: "operational",
      worker: r.rows[0] || { online: false },
      availability,
    };
  }
  @Post("auth/register") async register(
    @Body() body: unknown,
    @Res({ passthrough: true }) res: Response,
  ) {
    const b = parse(
      z.object({
        email,
        password,
        displayName: z.string().trim().min(2).max(40),
      }),
      body,
    );
    if (confirmEmails) requireMail();
    const id = randomUUID();
    const hash = await hashPassword(b.password);
    if (confirmEmails) {
      // Same answer either way: only the inbox owner learns whether an account exists.
      const taken = await this.db.pool.query("SELECT 1 FROM users WHERE email=$1", [b.email]);
      if (taken.rowCount) await sendLink(this.db, "reset", b.email);
      else await sendLink(this.db, "register", b.email, { passwordHash: hash, displayName: b.displayName });
      return { confirmEmail: true };
    }
    try {
      await this.db.pool.query(
        "INSERT INTO users(id,email,password_hash,display_name) VALUES($1,$2,$3,$4)",
        [id, b.email, hash, b.displayName],
      );
    } catch (e: any) {
      if (e.code === "23505")
        throw new HttpException(
          "An account with this email already exists.",
          409,
        );
      throw e;
    }
    await issueSession(this.db, res, id);
    return { id, email: b.email, display_name: b.displayName, is_admin: false };
  }
  @Post("auth/login") @HttpCode(200) async login(
    @Body() body: unknown,
    @Res({ passthrough: true }) res: Response,
  ) {
    const b = parse(
      z.object({
        email: z.union([email, z.string().trim().toLowerCase().regex(/^[a-z0-9_][a-z0-9_-]{1,39}$/)]),
        password: z.string().min(1).max(128),
      }),
      body,
    );
    const r = await this.db.pool.query("SELECT * FROM users WHERE email=$1 OR login_alias=$1", [
      b.email,
    ]);
    const user = r.rows[0];
    const pending = user ? undefined : (await this.db.pool.query(
      `SELECT password_hash, display_name FROM email_tokens
       WHERE email=$1 AND kind='register' AND expires_at>now() ORDER BY created_at DESC LIMIT 1`,
      [b.email],
    )).rows[0];
    const valid = await verifyPassword(
      b.password,
      (user || pending)?.password_hash ||
        "00000000000000000000000000000000:" + "00".repeat(64),
    );
    if (valid && pending) {
      await sendLink(this.db, "register", b.email, {
        passwordHash: pending.password_hash,
        displayName: pending.display_name,
      });
      throw new HttpException("Confirm your email first. Open the latest link we sent you.", 403);
    }
    if (!user || !valid)
      throw new HttpException("Email or password is incorrect.", 401);
    await issueSession(this.db, res, user.id);
    return {
      id: user.id,
      email: user.email,
      display_name: user.display_name,
      is_admin: user.is_admin,
    };
  }
  @Post("auth/verify") @HttpCode(200) async verify(
    @Body() body: unknown,
    @Res({ passthrough: true }) res: Response,
  ) {
    const b = parse(z.object({ token: linkToken }), body);
    const r = await this.db.pool.query(
      `WITH pending AS (
        DELETE FROM email_tokens WHERE token_hash=$2 AND kind='register' AND expires_at>now() RETURNING *
      )
      INSERT INTO users(id,email,password_hash,display_name)
      SELECT $1,email,password_hash,display_name FROM pending
      ON CONFLICT DO NOTHING RETURNING id,email,display_name,is_admin`,
      [randomUUID(), digest(b.token)],
    );
    if (!r.rowCount)
      throw new BadRequestException(
        "This link has expired or was already used. If you confirmed your email before, sign in.",
      );
    await this.db.pool.query("DELETE FROM email_tokens WHERE email=$1", [r.rows[0].email]);
    await issueSession(this.db, res, r.rows[0].id);
    return r.rows[0];
  }
  @Post("auth/forgot") @HttpCode(200) async forgot(@Body() body: unknown) {
    const b = parse(z.object({ email }), body);
    requireMail();
    const r = await this.db.pool.query("SELECT 1 FROM users WHERE email=$1", [b.email]);
    // Not awaited: waiting for SMTP would reveal that the account exists.
    if (r.rowCount)
      sendLink(this.db, "reset", b.email).catch((e) => console.error("Password reset:", e.message));
    return { ok: true };
  }
  @Post("auth/reset") @HttpCode(200) async reset(
    @Body() body: unknown,
    @Res({ passthrough: true }) res: Response,
  ) {
    const b = parse(z.object({ token: linkToken, password }), body);
    const r = await this.db.pool.query(
      `WITH used AS (
        DELETE FROM email_tokens WHERE token_hash=$1 AND kind='reset' AND expires_at>now() RETURNING email
      ), changed AS (
        UPDATE users u SET password_hash=$2 FROM used WHERE u.email=used.email
        RETURNING u.id, u.email, u.display_name, u.is_admin
      ), signed_out AS (
        DELETE FROM sessions WHERE user_id IN (SELECT id FROM changed)
      )
      SELECT * FROM changed`,
      [digest(b.token), await hashPassword(b.password)],
    );
    if (!r.rowCount)
      throw new BadRequestException("This link has expired or was already used. Request a new one.");
    await this.db.pool.query("DELETE FROM email_tokens WHERE email=$1", [r.rows[0].email]);
    await issueSession(this.db, res, r.rows[0].id);
    return r.rows[0];
  }
  @Get("auth/me") @UseGuards(SessionGuard) me(@Req() req: AuthRequest) {
    return req.user;
  }
  @Post("auth/logout") @HttpCode(200) async logout(
    @Req() req: AuthRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    const token = sessionToken(req);
    if (token)
      await this.db.pool.query("DELETE FROM sessions WHERE token_hash=$1", [
        digest(token),
      ]);
    res.clearCookie("kz_session", { path: "/" });
    return { ok: true };
  }
  @Patch("account") @UseGuards(SessionGuard) async account(
    @Req() req: AuthRequest,
    @Body() body: unknown,
  ) {
    const b = parse(
      z.object({ displayName: z.string().trim().min(2).max(40) }),
      body,
    );
    await this.db.pool.query("UPDATE users SET display_name=$1 WHERE id=$2", [
      b.displayName,
      req.user.id,
    ]);
    return { ...req.user, display_name: b.displayName };
  }
  @Post("account/password") @UseGuards(SessionGuard) async changePassword(
    @Req() req: AuthRequest,
    @Body() body: unknown,
    @Res({ passthrough: true }) res: Response,
  ) {
    const b = parse(
      z.object({
        currentPassword: z.string().min(1).max(128),
        newPassword: password,
      }),
      body,
    );
    const r = await this.db.pool.query(
      "SELECT password_hash FROM users WHERE id=$1",
      [req.user.id],
    );
    if (!(await verifyPassword(b.currentPassword, r.rows[0].password_hash)))
      throw new BadRequestException("Current password is incorrect.");
    const c = await this.db.pool.connect();
    try {
      await c.query("BEGIN");
      await c.query("UPDATE users SET password_hash=$1 WHERE id=$2", [
        await hashPassword(b.newPassword),
        req.user.id,
      ]);
      await c.query("DELETE FROM sessions WHERE user_id=$1", [req.user.id]);
      await c.query("DELETE FROM email_tokens WHERE email=$1", [req.user.email]);
      await c.query("COMMIT");
    } catch (e) {
      await c.query("ROLLBACK");
      throw e;
    } finally {
      c.release();
    }
    await issueSession(this.db, res, req.user.id);
    return { ok: true };
  }
  @Get("internal/channel/:slug")
  workerProfile(@Param("slug") slug: string, @Query("interval") interval: string,
                @Headers("x-channel-cache-key") key?: string) {
    if (!key || key !== process.env.CHANNEL_CACHE_KEY) throw new NotFoundException();
    return workerChannel(parse(channel, slug), parse(z.coerce.number().int().min(5).max(120), interval));
  }
  @Get("channel-checker/:name") @UseGuards(SessionGuard)
  channelChecker(@Param("name") name: string) {
    return checkChannel(name);
  }
  @Get("kick/:slug") @UseGuards(SessionGuard)
  preview(@Param("slug") slug: string, @Query("live") live?: string) {
    return kickChannel(parse(channel, slug), live === "1");
  }
  @Get("kick/:slug/clips") @UseGuards(SessionGuard)
  clips(@Param("slug") slug: string) {
    return kickClips(parse(channel, slug));
  }
  @Get("dashboard") @UseGuards(SessionGuard) async dashboard(
    @Req() req: AuthRequest,
  ) {
    const [subs, user, worker, events, support] = await Promise.all([
      this.db.pool.query(
        "SELECT *, CASE WHEN runtime_at>now()-interval '15 seconds' THEN active_viewers ELSE 0 END AS active_viewers, CASE WHEN expires_at<=now() THEN 'expired' WHEN desired_state='paused' THEN 'paused' WHEN runtime_at IS NULL OR runtime_at<now()-interval '15 seconds' THEN 'worker_offline' ELSE status END AS status FROM subscriptions WHERE user_id=$1 AND (NOT test_access OR $2) ORDER BY (expires_at>now()) DESC, test_access, (plan_id!='trial') DESC, created_at DESC",
        [req.user.id, payments.adminTestAccess && req.user.is_admin],
      ),
      this.db.pool.query(
        "SELECT trial_used,created_at FROM users WHERE id=$1",
        [req.user.id],
      ),
      this.db.pool.query(
        "SELECT last_seen,last_seen>now()-interval '15 seconds' AS online FROM worker_runtime WHERE id='main'",
      ),
      this.db.pool.query(
        "SELECT e.*,s.channel FROM events e JOIN subscriptions s ON s.id=e.subscription_id WHERE s.user_id=$1 ORDER BY e.id DESC LIMIT 50",
        [req.user.id],
      ),
      this.db.pool.query(
        `SELECT (SELECT count(*)::int FROM tickets WHERE user_id=$1 AND user_unread) AS unread,
          CASE WHEN $2 THEN (SELECT count(*)::int FROM tickets
            WHERE status='open' AND NOT last_from_admin) ELSE 0 END AS waiting`,
        [req.user.id, req.user.is_admin],
      ),
    ]);
    return {
      user: { ...req.user, ...user.rows[0] },
      subscriptions: subs.rows,
      worker: worker.rows[0] || { online: false },
      events: events.rows,
      support: support.rows[0],
      availability,
    };
  }
  @Post("subscriptions/trial") @UseGuards(SessionGuard) async trial(
    @Req() req: AuthRequest,
    @Body() body: unknown,
  ) {
    const b = parse(z.object({ channel }), body);
    const c = await this.db.pool.connect();
    try {
      await c.query("BEGIN");
      const u = await c.query(
        "SELECT trial_used FROM users WHERE id=$1 FOR UPDATE",
        [req.user.id],
      );
      if (u.rows[0].trial_used)
        throw new BadRequestException(
          "Your free trial has already been claimed.",
        );
      if ((await c.query("SELECT 1 FROM subscriptions WHERE user_id=$1 AND expires_at>now()",[req.user.id])).rowCount)
        throw new BadRequestException("You already have an active plan.");
      await c.query("UPDATE users SET trial_used=true WHERE id=$1", [
        req.user.id,
      ]);
      const id = randomUUID();
      const r = await c.query(
        "INSERT INTO subscriptions(id,user_id,plan_id,channel,viewer_limit,target_viewers,expires_at) VALUES($1,$2,'trial',$3,20,20,now()+interval '30 minutes') RETURNING *",
        [id, req.user.id, b.channel],
      );
      await c.query(
        "INSERT INTO events(subscription_id,message) VALUES($1,'Free viewer trial activated. Press Start to connect.')",
        [id],
      );
      await c.query("COMMIT");
      return r.rows[0];
    } catch (e) {
      await c.query("ROLLBACK");
      throw e;
    } finally {
      c.release();
    }
  }
  @Get("subscriptions/:id/history") @UseGuards(SessionGuard)
  async history(@Req() req: AuthRequest, @Param("id") rawId: string) {
    const result = await this.db.pool.query(
      `SELECT h.* FROM viewer_settings_history h
       JOIN subscriptions s ON s.id=h.subscription_id
       WHERE s.id=$1 AND s.user_id=$2 ORDER BY h.id DESC LIMIT 20`,
      [parse(z.uuid(), rawId), req.user.id],
    );
    return result.rows;
  }
  @Patch("subscriptions/:id") @UseGuards(SessionGuard) async update(
    @Req() req: AuthRequest,
    @Param("id") rawId: string,
    @Body() body: unknown,
  ) {
    const id = parse(z.uuid(), rawId);
    const b = parse(
      z.object({
        channel: channel.optional(),
        targetViewers: z.number().int().min(1).max(600).optional(),
        desiredState: z.enum(["running", "paused"]).optional(),
        startDelaySeconds: z.number().int().min(0).max(300).optional(),
        rampSeconds: z.number().int().min(0).max(3600).optional(),
        fluctuationPercent: z.number().int().min(0).max(20).optional(),
        rampStartPercent: z.number().int().min(0).max(100).optional(),
        rampEndPercent: z.number().int().min(0).max(100).optional(),
      }),
      body,
    );
    const c = await this.db.pool.connect();
    try {
      await c.query("BEGIN");
      const r = await c.query(
        "SELECT *,expires_at<=now() AS expired FROM subscriptions WHERE id=$1 AND user_id=$2 AND (NOT test_access OR $3) FOR UPDATE",
        [id, req.user.id, payments.adminTestAccess && req.user.is_admin],
      );
      const s = r.rows[0];
      if (!s) throw new NotFoundException("Subscription not found.");
      if (s.expired)
        throw new BadRequestException("This subscription has expired.");
      if (b.targetViewers && b.targetViewers > s.viewer_limit)
        throw new BadRequestException(
          `Your plan supports up to ${s.viewer_limit} viewers.`,
        );
      const changed = (b.channel ?? s.channel) !== s.channel ||
        (b.targetViewers ?? s.target_viewers) !== s.target_viewers ||
        (b.startDelaySeconds ?? s.start_delay_seconds) !== s.start_delay_seconds ||
        (b.rampSeconds ?? s.ramp_seconds) !== s.ramp_seconds;
      if (changed) {
        await c.query(
          `INSERT INTO viewer_settings_history
           (subscription_id,channel,target_viewers,start_delay_seconds,ramp_seconds)
           VALUES ($1,$2,$3,$4,$5)`,
          [id,s.channel,s.target_viewers,s.start_delay_seconds,s.ramp_seconds],
        );
        await c.query(
          `DELETE FROM viewer_settings_history WHERE subscription_id=$1 AND id IN
           (SELECT id FROM viewer_settings_history WHERE subscription_id=$1 ORDER BY id DESC OFFSET 20)`,
          [id],
        );
      }
      const next = await c.query(
        `UPDATE subscriptions SET channel=$1,target_viewers=$2,desired_state=$3,
         start_delay_seconds=$4,ramp_seconds=$5,
         fluctuation_percent=$6,ramp_start_percent=$7,ramp_end_percent=$8,
         updated_at=now(),
         session_started_at=CASE WHEN $3='paused' THEN NULL
           WHEN desired_state='paused' OR channel<>$1 THEN now()
           ELSE session_started_at END WHERE id=$9 RETURNING *`,
        [
          b.channel ?? s.channel,
          b.targetViewers ?? s.target_viewers,
          b.desiredState ?? s.desired_state,
          b.startDelaySeconds ?? s.start_delay_seconds,
          b.rampSeconds ?? s.ramp_seconds,
          b.fluctuationPercent ?? s.fluctuation_percent,
          b.rampStartPercent ?? s.ramp_start_percent,
          b.rampEndPercent ?? s.ramp_end_percent,
          id,
        ],
      );
      await c.query(
        "INSERT INTO events(subscription_id,message) VALUES($1,$2)",
        [
          id,
          b.desiredState
            ? `Viewer engine ${b.desiredState === "running" ? "start" : "pause"} requested.`
            : "Viewer configuration updated.",
        ],
      );
      await c.query("COMMIT");
      return next.rows[0];
    } catch (e) {
      await c.query("ROLLBACK");
      throw e;
    } finally {
      c.release();
    }
  }
  @Get("subscriptions/:id/samples") @UseGuards(SessionGuard) async samples(
    @Req() req: AuthRequest,
    @Param("id") rawId: string,
    @Query("since") since?: string,
  ) {
    const id = parse(z.uuid(), rawId);
    const start = parse(z.iso.datetime().optional(), since);
    const r = await this.db.pool.query(
      `SELECT v.active_viewers, v.observed_viewers, v.created_at
       FROM viewer_samples v JOIN subscriptions s ON s.id=v.subscription_id
       WHERE s.id=$1 AND s.user_id=$2 AND v.channel=s.channel
         AND v.created_at >= greatest(now()-interval '72 hours', $3::timestamptz)
         AND v.created_at <= now()
       ORDER BY v.created_at`,
      [id, req.user.id, start],
    );
    return r.rows;
  }
  @Get("tickets") @UseGuards(SessionGuard) async tickets(
    @Req() req: AuthRequest,
  ) {
    return (
      await this.db.pool.query(
        "SELECT * FROM tickets WHERE user_id=$1 ORDER BY updated_at DESC, id",
        [req.user.id],
      )
    ).rows;
  }
  @Post("tickets") @UseGuards(SessionGuard) async ticket(
    @Req() req: AuthRequest,
    @Body() body: unknown,
  ) {
    const b = parse(
      z.object({
        subject: z.string().trim().min(3).max(120),
        message: z.string().trim().min(10).max(4000),
      }),
      body,
    );
    // ponytail: parallel requests can slip past the count; nginx rate limits cap that.
    const saved = await this.db.pool.query(
      `INSERT INTO tickets(id,user_id,subject,message) SELECT $1,$2,$3,$4
       WHERE (SELECT count(*) FROM tickets WHERE user_id=$2 AND status='open')<10 RETURNING *`,
      [randomUUID(), req.user.id, b.subject, b.message],
    );
    if (!saved.rowCount)
      throw new HttpException("You already have 10 open requests. Reply in one of them instead.", 429);
    return saved.rows[0];
  }
  @Get("tickets/:id") @UseGuards(SessionGuard) async ticketThread(
    @Req() req: AuthRequest,
    @Param("id") rawId: string,
  ) {
    const id = parse(z.uuid(), rawId);
    // Mark as read before loading, so a reply landing in between stays unread.
    const ticket = await this.db.pool.query(
      "UPDATE tickets SET user_unread=false WHERE id=$1 AND user_id=$2 RETURNING *",
      [id, req.user.id],
    );
    if (!ticket.rowCount) throw new NotFoundException("Ticket not found.");
    return { ...ticket.rows[0], messages: await ticketMessages(this.db, id) };
  }
  @Post("tickets/:id/messages") @UseGuards(SessionGuard) async replyTicket(
    @Req() req: AuthRequest,
    @Param("id") rawId: string,
    @Body() body: unknown,
  ) {
    const id = parse(z.uuid(), rawId);
    const { message } = parse(z.strictObject({ message: ticketReply }), body);
    const sent = await this.db.pool.query(
      "SELECT count(*)::int AS n FROM ticket_messages WHERE ticket_id=$1 AND NOT from_admin",
      [id],
    );
    if (sent.rows[0].n >= 200)
      throw new HttpException("This conversation is full. Open a new request.", 429);
    const result = await this.db.pool.query(
      `WITH ticket AS (
        UPDATE tickets SET status='open', last_from_admin=false, updated_at=now()
        WHERE id=$1 AND user_id=$2 RETURNING id
      )
      INSERT INTO ticket_messages(ticket_id, from_admin, message) SELECT id, false, $3 FROM ticket`,
      [id, req.user.id, message],
    );
    if (!result.rowCount) throw new NotFoundException("Ticket not found.");
    return { ok: true };
  }
}
