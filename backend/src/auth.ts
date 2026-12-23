import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";
import { Request, Response } from "express";
import {
  createHash,
  randomBytes,
  scrypt as scryptCallback,
  timingSafeEqual,
} from "node:crypto";
import { promisify } from "node:util";
import { Database } from "./database";
const scrypt = promisify(scryptCallback);
export type AuthRequest = Request & {
  user: { id: string; email: string; display_name: string; is_admin: boolean };
};
export const digest = (v: string) =>
  createHash("sha256").update(v).digest("hex");
export async function hashPassword(password: string) {
  const salt = randomBytes(16).toString("hex");
  const hash = (await scrypt(password, salt, 64)) as Buffer;
  return `${salt}:${hash.toString("hex")}`;
}
export async function verifyPassword(password: string, encoded: string | null) {
  if (!encoded) return false;
  const [salt, hex] = encoded.split(":");
  const hash = (await scrypt(password, salt, 64)) as Buffer;
  const stored = Buffer.from(hex, "hex");
  return stored.length === hash.length && timingSafeEqual(hash, stored);
}
export function sessionToken(req: Request) {
  return req.headers.cookie
    ?.split(";")
    .map((v) => v.trim())
    .find((v) => v.startsWith("kz_session="))
    ?.slice(11);
}
export async function issueSession(db: Database, res: Response, id: string) {
  const token = randomBytes(32).toString("hex");
  await db.pool.query("DELETE FROM sessions WHERE expires_at<now()");
  await db.pool.query(
    "INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '7 days')",
    [digest(token), id],
  );
  // Only the configured HTTP LAN host can receive a non-Secure session.
  const lan = process.env.APP_LAN_ORIGIN;
  const local = lan?.startsWith("http://") && res.req?.get("origin") === lan
    && res.req.hostname === new URL(lan).hostname;
  res.cookie("kz_session", token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.COOKIE_SECURE === "true" && !local,
    maxAge: 7 * 86400000,
    path: "/",
  });
}
@Injectable()
export class SessionGuard implements CanActivate {
  constructor(private db: Database) {}
  async canActivate(ctx: ExecutionContext) {
    const req = ctx.switchToHttp().getRequest<AuthRequest>();
    const token = sessionToken(req);
    if (!token || !/^[a-f0-9]{64}$/.test(token))
      throw new UnauthorizedException("Please sign in.");
    const result = await this.db.pool.query(
      "SELECT u.id,u.email,u.display_name,u.is_admin FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=$1 AND s.expires_at>now()",
      [digest(token)],
    );
    if (!result.rowCount)
      throw new UnauthorizedException("Your session has expired.");
    req.user = result.rows[0];
    return true;
  }
}

@Injectable()
export class AdminGuard implements CanActivate {
  canActivate(ctx: ExecutionContext) {
    if (!ctx.switchToHttp().getRequest<AuthRequest>().user?.is_admin)
      throw new ForbiddenException("Administrator access is required.");
    return true;
  }
}
