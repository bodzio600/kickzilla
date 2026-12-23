import { ServiceUnavailableException } from "@nestjs/common";
import { randomBytes } from "node:crypto";
import { createTransport } from "nodemailer";
import { digest } from "./auth";
import { Database } from "./database";

const { APP_ENV, APP_URL, COOKIE_SECURE, SMTP_HOST, SMTP_USER, SMTP_PASSWORD, SMTP_FROM } = process.env;
const port = Number(process.env.SMTP_PORT) || 587;
export const confirmEmails = APP_ENV === "production";

const transport = SMTP_HOST && SMTP_FROM && APP_URL
  ? createTransport({
      host: SMTP_HOST,
      port,
      secure: port === 465,
      // Never send credentials over an unencrypted connection.
      requireTLS: !!SMTP_USER,
      auth: SMTP_USER ? { user: SMTP_USER, pass: SMTP_PASSWORD } : undefined,
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 20000,
    })
  : null;

export async function checkMail() {
  if (confirmEmails && (COOKIE_SECURE !== "true" || !APP_URL?.startsWith("https://")))
    console.warn("Production should use an https:// APP_URL and COOKIE_SECURE=true.");
  if (!transport) {
    if (confirmEmails) console.error("SMTP is not configured: registration and password reset are unavailable. Set SMTP_HOST and SMTP_FROM.");
    return;
  }
  try {
    await transport.verify();
    console.log("SMTP connection verified.");
  } catch (e) {
    console.error("SMTP check failed:", (e as Error).message);
  }
}
export function requireMail() {
  if (!transport)
    throw new ServiceUnavailableException("Email delivery is not configured. Contact the operator.");
}

const texts = {
  register: {
    subject: "Confirm your kickZILLA account",
    intro: "Confirm this email address to finish creating your account.",
    action: "Confirm email",
    path: "/verify",
    hours: 24,
  },
  reset: {
    subject: "Reset your kickZILLA password",
    intro: "Use this link to choose a new password for your existing account.",
    action: "Choose a new password",
    path: "/reset-password",
    hours: 1,
  },
};
export async function sendLink(
  db: Database,
  kind: keyof typeof texts,
  email: string,
  pending?: { passwordHash: string; displayName: string },
) {
  requireMail();
  const text = texts[kind];
  const token = randomBytes(32).toString("hex");
  await db.pool.query("DELETE FROM email_tokens WHERE expires_at<now()-interval '1 hour'");
  // At most 5 emails an hour per address, skipped silently so the limit reveals nothing.
  // ponytail: parallel requests can slip past the count; the per-IP limit caps that.
  const saved = await db.pool.query(
    `INSERT INTO email_tokens(token_hash,kind,email,password_hash,display_name,expires_at)
     SELECT $1,$2,$3,$4,$5,now()+make_interval(hours => $6)
     WHERE (SELECT count(*) FROM email_tokens WHERE email=$3 AND created_at>now()-interval '1 hour')<5`,
    [digest(token), kind, email, pending?.passwordHash, pending?.displayName, text.hours],
  );
  if (!saved.rowCount) return;
  // The fragment keeps the token out of server logs and referrers.
  const url = new URL(text.path, APP_URL).href + "#" + token;
  const expiry = `The link works once and expires in ${text.hours === 1 ? "1 hour" : text.hours + " hours"}.`;
  const ignore = "If you did not ask for this, ignore this email.";
  try {
    await transport!.sendMail({
      from: SMTP_FROM,
      to: email,
      subject: text.subject,
      text: `${text.intro}\n\n${url}\n\n${expiry}\n${ignore}\n`,
      html: `<div style="background:#0b100d;padding:32px 16px;font-family:Arial,sans-serif">
<div style="max-width:480px;margin:auto;background:#131614;border:1px solid #2a312c;border-radius:20px;padding:32px;color:#edf2ed">
<div style="font-size:22px;margin-bottom:24px">kick<b style="color:#53fc18">ZILLA</b></div>
<p style="font-size:16px;line-height:1.5;margin:0 0 24px">${text.intro}</p>
<a href="${url}" style="display:inline-block;background:#53fc18;color:#091604;font-weight:bold;text-decoration:none;padding:13px 22px;border-radius:999px">${text.action}</a>
<p style="font-size:13px;line-height:1.6;color:#a5b1a7;margin:24px 0 0">${expiry}<br>${ignore}</p>
<p style="font-size:12px;line-height:1.5;color:#a5b1a7;word-break:break-all;margin:16px 0 0">${url}</p>
</div></div>`,
    });
  } catch (e) {
    console.error("Sending email failed:", (e as Error).message);
    await db.pool.query("DELETE FROM email_tokens WHERE token_hash=$1", [digest(token)]);
    throw new ServiceUnavailableException("The email could not be sent. Try again in a few minutes.");
  }
}

export function adminMailReady() {
  return !!transport;
}

export async function sendAdminMail(to:string, text:string) {
  if (!transport) throw new Error("SMTP unavailable");
  await transport.sendMail({ from:SMTP_FROM, to, subject:"kickZILLA · " + text, text });
}
