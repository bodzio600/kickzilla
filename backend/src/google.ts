import { BadRequestException, UnauthorizedException, Body, Controller, Get, Post, Query, Req, Res, ServiceUnavailableException, UseGuards } from "@nestjs/common";
import { CodeChallengeMethod, OAuth2Client } from "google-auth-library";
import { randomBytes, randomUUID } from "node:crypto";
import { Request, Response } from "express";
import { z } from "zod";
import { AuthRequest, digest, issueSession, SessionGuard, sessionToken } from "./auth";
import { Database } from "./database";

const path = "/api/auth/google/callback";
const cookie = "kz_google";
const settings = "/dashboard/settings";
const random = () => randomBytes(32).toString("base64url");

function config() {
  const { GOOGLE_CLIENT_ID: id, GOOGLE_CLIENT_SECRET: secret, APP_URL: origin } = process.env;
  if (!id || !secret || !origin || !URL.canParse(origin)) return;
  const url = new URL(origin);
  if (url.origin !== origin || !(url.protocol === "https:" ||
    (url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname)))) return;
  return { id, origin, client: new OAuth2Client(id, secret, origin + path) };
}

function destination(value: unknown) {
  if (typeof value !== "string" || value.length > 1500 || !/^\/dashboard(?:[/?]|$)/.test(value)) return "/dashboard";
  const url = new URL(value, "https://local.invalid");
  return /^\/dashboard(?:\/|$)/.test(url.pathname) ? url.pathname + url.search : "/dashboard";
}

@Controller("api/auth/google")
export class GoogleController {
  constructor(private db: Database) {}

  @Get("config")
  config() {
    const google = config();
    return { enabled: !!google, origin:google?.origin };
  }

  @Get("account") @UseGuards(SessionGuard)
  async account(@Req() req: AuthRequest) {
    const result = await this.db.pool.query(
      "SELECT google_sub IS NOT NULL AS linked, password_hash IS NOT NULL AS password FROM users WHERE id=$1",
      [req.user.id],
    );
    return { ...this.config(), ...result.rows[0] };
  }

  @Post("start")
  async start(@Body() body: unknown, @Req() req: Request, @Res({passthrough:true}) res: Response) {
    const google = config();
    if (!google || req.get("origin") !== google.origin)
      throw new ServiceUnavailableException("Google sign-in is unavailable at this address.");
    const parsed = z.object({ next:z.string().optional(), link:z.boolean().optional() }).safeParse(body);
    if (!parsed.success) throw new BadRequestException("Invalid sign-in request.");
    const input = parsed.data;
    const session = sessionToken(req);
    const linkSession = input.link && session ? digest(session) : null;
    if (input.link && (!linkSession || !(await this.db.pool.query(
      "SELECT 1 FROM sessions WHERE token_hash=$1 AND expires_at>now()", [linkSession],
    )).rowCount)) throw new UnauthorizedException("Please sign in again.");
    const browser = random(), state = random();
    const { codeVerifier, codeChallenge } = await google.client.generateCodeVerifierAsync();
    await this.db.pool.query("DELETE FROM google_signins WHERE expires_at<=now()");
    await this.db.pool.query(
      `INSERT INTO google_signins(state_hash,browser_hash,verifier,destination,link_session)
       VALUES($1,$2,$3,$4,$5)`,
      [digest(state),digest(browser),codeVerifier,input.link ? settings : destination(input.next),
        linkSession],
    );
    res.cookie(cookie, browser, { httpOnly:true, sameSite:"lax", path, maxAge:600000,
      secure:google.origin.startsWith("https:") });
    const url = new URL(google.client.generateAuthUrl({
      state, scope:["openid","email","profile"], prompt:"select_account",
      code_challenge:codeChallenge, code_challenge_method:CodeChallengeMethod.S256,
    }));
    url.searchParams.set("nonce", digest(codeVerifier));
    return { url:url.href };
  }

  @Get("callback")
  async callback(@Query() query: Record<string,unknown>, @Req() req: Request, @Res() res: Response) {
    const google = config();
    const browser = req.headers.cookie?.split(";").map(v=>v.trim()).find(v=>v.startsWith(cookie+"="))?.split("=")[1];
    let failure = "/login";
    const fail = (reason="failed") => res.redirect(failure+"?google="+reason);
    if (!google || !browser || typeof query.state !== "string") return fail();
    try {
      const flow = (await this.db.pool.query(
        `DELETE FROM google_signins WHERE state_hash=$1 AND browser_hash=$2 AND expires_at>now() RETURNING *`,
        [digest(query.state), digest(browser)],
      )).rows[0];
      if (!flow) return fail();
      res.clearCookie(cookie,{path});
      if (flow.link_session) failure = settings;
      if (query.error === "access_denied") return fail("cancelled");
      if (typeof query.code !== "string") return fail();
      const { tokens } = await google.client.getToken({code:query.code,codeVerifier:flow.verifier});
      if (!tokens.id_token) return fail();
      const ticket = await google.client.verifyIdToken({ idToken:tokens.id_token, audience:google.id });
      const p = ticket.getPayload();
      if (!p?.sub || p.nonce !== digest(flow.verifier) || p.email_verified !== true ||
          !p.email || !z.email().max(254).safeParse(p.email).success) return fail();
      const email = p.email.toLowerCase();
      if (flow.link_session) {
        if (digest(sessionToken(req) || "") !== flow.link_session) return fail();
        const linked = await this.db.pool.query(
          `UPDATE users u SET google_sub=$1 FROM sessions s WHERE s.token_hash=$2 AND s.expires_at>now()
           AND u.id=s.user_id AND u.email=$3 AND u.google_sub IS NULL`,
          [p.sub, flow.link_session, email],
        );
        return linked.rowCount ? res.redirect(settings) : fail("mismatch");
      }

      // Never grant access to an existing password account based on email alone.
      const name = p.name?.trim().slice(0,40) || "";
      const result = await this.db.pool.query(
        `INSERT INTO users(id,email,display_name,google_sub) VALUES($1,$2,$3,$4)
         ON CONFLICT DO NOTHING RETURNING id`,
        [randomUUID(),email,name.length>=2 ? name : "KickZilla",p.sub],
      );
      const user = result.rows[0] || (await this.db.pool.query(
        "SELECT id FROM users WHERE google_sub=$1 AND email=$2", [p.sub,email],
      )).rows[0];
      if (!user) return fail("existing");
      await issueSession(this.db,res,user.id);
      return res.redirect(flow.destination);
    } catch {
      // Google client errors can contain credentials and authorization codes.
      return fail();
    }
  }
}
