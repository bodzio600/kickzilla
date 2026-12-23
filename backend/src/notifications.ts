import { Injectable, OnApplicationBootstrap, OnModuleDestroy } from "@nestjs/common";
import { z } from "zod";
import { Database } from "./database";
import { adminMailReady, sendAdminMail } from "./mail";

const webhook = process.env.DISCORD_WEBHOOK_URL?.trim() || "";
const email = process.env.ADMIN_NOTIFICATION_EMAIL?.trim() || "";
export const ready = {
  discord: /^https:\/\/discord\.com\/api\/(v\d+\/)?webhooks\/\d+\/[\w.-]+$/.test(webhook),
  email: adminMailReady() && z.email().safeParse(email).success,
};
export const labels = {
  purchase:"New purchase", renewal:"Subscription renewed", refund:"Full refund", test:"TEST payment",
};
type Medium = keyof typeof ready;

export async function deliver(medium:Medium, text:string) {
  if (!ready[medium]) throw new Error("Missing configuration");
  if (medium==="email") return sendAdminMail(email,text);
  const response = await fetch(webhook+"?wait=true", {
    method:"POST", redirect:"error", signal:AbortSignal.timeout(8000),
    headers:{"Content-Type":"application/json"},
    body:JSON.stringify({content:"🐲 **kickZILLA** · "+text, allowed_mentions:{parse:[]}}),
  });
  await response.body?.cancel();
  if (!response.ok) throw new Error("Discord rejected notification");
}

@Injectable()
export class Notifications implements OnApplicationBootstrap, OnModuleDestroy {
  constructor(private db:Database) {}
  private timer?:NodeJS.Timeout;
  private running=false;
  onApplicationBootstrap() {
    this.timer=setInterval(()=>void this.tick(),3000);
  }
  onModuleDestroy() { clearInterval(this.timer); }

  private async tick() {
    if (this.running || !(ready.discord || ready.email)) return;
    this.running=true;
    try {
      // Claim one message with a lease so a restart or another replica can retry.
      const {rows:[job]}=await this.db.pool.query(`
        WITH next AS (
          SELECT q.* FROM notification_queue q JOIN notification_settings s USING(kind)
          WHERE sent_at IS NULL AND attempts<5 AND due<=now()
            AND ((medium='email' AND s.email AND $1) OR (medium='discord' AND s.discord AND $2))
          ORDER BY due LIMIT 1 FOR UPDATE OF q SKIP LOCKED
        )
        UPDATE notification_queue q SET attempts=q.attempts+1,
          due=now()+interval '1 minute' * power(2,q.attempts)
        FROM next n, orders o WHERE (q.order_id,q.kind,q.medium)=(n.order_id,n.kind,n.medium)
          AND o.id=q.order_id
        RETURNING q.*,o.channel,o.plan,o.days,o.amount`,[ready.email,ready.discord]);
      if (!job) return;
      const title=labels[job.kind as keyof typeof labels];
      const text = `${title} · ${job.plan} / ${job.days}d · $${(job.amount/100).toFixed(2)} · ${job.channel}`;
      await deliver(job.medium,text);
      await this.db.pool.query("UPDATE notification_queue SET sent_at=now() WHERE order_id=$1 AND kind=$2 AND medium=$3",
        [job.order_id,job.kind,job.medium]);
    } catch {
      console.warn("Admin notification failed. Check delivery settings.");
    } finally { this.running=false; }
  }
}
