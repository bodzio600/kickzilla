import { payments } from "./payment-config";
import { setKickStorage } from "./kick";
import { Injectable, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { Pool } from "pg";
import { readFileSync } from "node:fs";
@Injectable()
export class Database implements OnModuleInit, OnModuleDestroy {
  private stopCleanup?: () => void;
  readonly pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    max: 10,
    connectionTimeoutMillis: 5000,
  });
  async onModuleInit() {
    const c = await this.pool.connect();
    try {
      await c.query("BEGIN");
      await c.query("SELECT pg_advisory_xact_lock(8320141)");
      await c.query(readFileSync("migrations/001_initial.sql", "utf8"));
      await c.query(readFileSync("migrations/002_orders.sql", "utf8"));
      await c.query(readFileSync("migrations/003_admin_settings.sql", "utf8"));
      await c.query(readFileSync("migrations/004_organic_ramp.sql", "utf8"));
      await c.query(readFileSync("migrations/005_ramp_speed.sql", "utf8"));
      await c.query(readFileSync("migrations/006_viewer_settings.sql", "utf8"));
      await c.query(readFileSync("migrations/007_login_alias.sql", "utf8"));
      await c.query(readFileSync("migrations/008_default_ramp.sql", "utf8"));
      await c.query(readFileSync("migrations/009_proxies.sql", "utf8"));
      await c.query(readFileSync("migrations/010_subscription_ramp.sql", "utf8"));
      await c.query(readFileSync("migrations/011_sample_channel.sql", "utf8"));
      await c.query(readFileSync("migrations/012_kick_media_cache.sql", "utf8"));
      await c.query(readFileSync("migrations/013_payment_modes.sql", "utf8"));
      await c.query(readFileSync("migrations/014_ticket_messages.sql", "utf8"));
      await c.query(readFileSync("migrations/015_email_tokens.sql", "utf8"));
      await c.query(readFileSync("migrations/016_recurring.sql", "utf8"));
      await c.query(readFileSync("migrations/017_test_access.sql", "utf8"));
      await c.query(readFileSync("migrations/018_google.sql", "utf8"));
      await c.query(readFileSync("migrations/019_notifications.sql", "utf8"));
      if (!payments.adminTestAccess) await c.query("UPDATE subscriptions SET expires_at=now(),desired_state='paused' WHERE test_access AND expires_at>now()");
      await c.query("COMMIT");
      this.stopCleanup = setKickStorage(this.pool);
    } catch (e) {
      await c.query("ROLLBACK");
      throw e;
    } finally {
      c.release();
    }
  }
  async onModuleDestroy() {
    this.stopCleanup?.();
    await this.pool.end();
  }
}
