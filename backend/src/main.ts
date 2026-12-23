import { Notifications } from "./notifications";
import { GoogleController } from "./google";
import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { Module } from "@nestjs/common";
import { Billing } from "./billing";
import { raw, json, Request, Response, NextFunction } from "express";
import { isIP } from "node:net";
import { ipKeyGenerator, rateLimit } from "express-rate-limit";
import { Database } from "./database";
import { checkMail } from "./mail";
import { AdminGuard, SessionGuard } from "./auth";
import { AppController } from "./app.controller";
import { AdminController } from "./admin.controller";
@Module({
  controllers: [GoogleController, AppController, Billing, AdminController],
  providers: [Database, Notifications, SessionGuard, AdminGuard],
})
class AppModule {}
async function main() {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required.");
  const app = await NestFactory.create(AppModule, { bodyParser: false });
  app.use("/api/billing/webhook", raw({ type: "application/json" }));
  app.use(json({ limit: "16kb" }));
  app.use((req: Request, res: Response, next: NextFunction) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "no-store");
    if (!["GET", "HEAD", "OPTIONS"].includes(req.method)) {
      const allowed = (
        process.env.APP_ORIGINS || "http://localhost:3100,http://127.0.0.1:3100"
      ).split(",");
      if (req.headers.origin && !allowed.includes(req.headers.origin))
        return res.status(403).json({ message: "Origin is not allowed." });
      if (req.headers["sec-fetch-site"] === "cross-site")
        return res
          .status(403)
          .json({ message: "Cross-site request rejected." });
    }
    next();
  });
  // General and sign-in limits live in frontend/nginx.conf; this port is loopback-only.
  app.use(
    "/api/channel-checker",
    rateLimit({
      windowMs: 60000,
      limit: 10,
      standardHeaders: "draft-8",
      legacyHeaders: false,
      // Our nginx overwrites X-Real-IP. The API port is loopback-only.
      keyGenerator: (req) => {
        const ip = req.get("X-Real-IP");
        return ipKeyGenerator(ip && isIP(ip) ? ip : req.ip || req.socket.remoteAddress!);
      },
      message: { message: "Too many channel checks. Try again in a minute." },
    }),
  );
  app.enableShutdownHooks();
  await app.listen(8100, "0.0.0.0");
  void checkMail();
}
main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
