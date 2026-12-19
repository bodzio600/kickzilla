import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { Module } from "@nestjs/common";
import { json, Request, Response, NextFunction } from "express";
import { rateLimit } from "express-rate-limit";
import { Database } from "./database";
import { SessionGuard } from "./auth";
import { AppController } from "./app.controller";
@Module({ controllers: [AppController], providers: [Database, SessionGuard] })
class AppModule {}
async function main() {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required.");
  const app = await NestFactory.create(AppModule, { bodyParser: false });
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
  app.use(
    "/api",
    rateLimit({
      windowMs: 60000,
      limit: 300,
      standardHeaders: "draft-8",
      legacyHeaders: false,
    }),
  );
  app.use(
    "/api/auth",
    rateLimit({
      windowMs: 15 * 60000,
      limit: 30,
      standardHeaders: "draft-8",
      legacyHeaders: false,
      message: {
        message: "Too many authentication requests. Try again later.",
      },
    }),
  );
  app.enableShutdownHooks();
  await app.listen(8100, "0.0.0.0");
}
main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
