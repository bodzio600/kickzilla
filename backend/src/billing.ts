import {
  BadRequestException, Body, ConflictException, Controller, Get, Headers, HttpCode,
  NotFoundException, Param, ParseUUIDPipe, Post, Query, Req, ServiceUnavailableException, UseGuards,
} from "@nestjs/common";
import Stripe from "stripe";
import { randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import { z } from "zod";
import { Database } from "./database";
import { AdminGuard, AuthRequest, SessionGuard } from "./auth";
import { plans } from "./catalog";
import { payments as config } from "./payment-config";

const cart = z.strictObject({
  recurring:z.literal(true),
  planId:z.string(), days:z.union([z.literal(7),z.literal(30)]),
  channel:z.string().trim().toLowerCase().regex(/^[a-z0-9_][a-z0-9_-]{1,24}$/),
});
type Order = {
  recurring:boolean; stripe_subscription:string|null; stripe_invoice:string|null;
  subscription_id:string|null; renewal_of:string|null;
  id:string; user_id:string; channel:string; plan:string; days:number; slots:number;
  amount:number; session_id:string|null; status:string; payment_mode:string;
  checkout_email:string; payment_intent:string|null; refunded_amount:number;
};
const fields = "o.id,o.plan,o.days,o.amount,o.channel,o.status,o.created_at,o.paid_at,o.synced_at,o.refunded_amount,o.disputed,o.sync_failed,o.payment_mode,o.recurring,o.renewal_of,o.renewal_status,o.cancel_at_end,o.period_end,o.attempts,o.next_attempt";
const unavailable = () => new ServiceUnavailableException("Payment service unavailable. Your order is saved. Try again shortly.");

@Controller("api/billing")
export class Billing {
  private stripe = config.enabled && config.stripe ? new Stripe(process.env.STRIPE_SECRET_KEY!, {
    timeout:8000, maxNetworkRetries:1,
  }) : null;
  private timer?:NodeJS.Timeout;
  private syncing = false;
  constructor(private db: Database) {}

  onModuleInit() {
    if (this.stripe) {
      this.timer=setInterval(()=>void this.sweep().catch(()=>console.warn("Order sync failed")),60000);
      this.timer.unref();
    }
  }
  onModuleDestroy() { clearInterval(this.timer); }

  private async tx<T>(fn:(c:PoolClient)=>Promise<T>) {
    const c=await this.db.pool.connect();
    try {
      await c.query("BEGIN");
      const result=await fn(c);
      await c.query("COMMIT");
      return result;
    } catch (e) {
      await c.query("ROLLBACK");
      throw e;
    } finally { c.release(); }
  }

  @Get() @UseGuards(SessionGuard)
  async list(@Req() req: AuthRequest) {
    const {rows}=await this.db.pool.query(
      `SELECT ${fields} FROM orders o WHERE user_id=$1 AND payment_mode=$2
       ORDER BY (status='pending') DESC,created_at DESC LIMIT 50`,[req.user.id,config.mode]);
    const renewal=(await this.db.pool.query(`SELECT ${fields},o.invoice_url,
      EXISTS(SELECT 1 FROM subscriptions s WHERE s.id=o.subscription_id AND s.user_id=o.user_id
        AND s.expires_at>now() AND (NOT s.test_access OR $3)) AS has_access FROM orders o
      WHERE user_id=$1 AND payment_mode=$2 AND stripe_subscription IS NOT NULL
      AND renewal_status NOT IN ('canceled','incomplete_expired')`,[req.user.id,config.mode,config.adminTestAccess && req.user.is_admin])).rows[0];
    return {...config,adminTestAccess:config.adminTestAccess && req.user.is_admin,orders:rows,renewal};
  }

  @Post("checkout") @UseGuards(SessionGuard)
  async checkout(@Req() req:AuthRequest,@Body() body:unknown) {
    if (!config.enabled) throw new ServiceUnavailableException("Checkout is disabled. Check payment configuration.");
    const input=cart.safeParse(body);
    if (!input.success) throw new BadRequestException("Check your plan, duration and channel.");
    const {planId,days,channel}=input.data;
    const plan=plans.find(p=>p.id===planId);
    if(!plan) throw new BadRequestException("Unknown plan.");
    const amount=100*(days===7?plan.weekly:plan.price);
    const order=await this.tx(async c=>{
      await c.query("SELECT id FROM users WHERE id=$1 FOR UPDATE",[req.user.id]);
      if((await c.query(`SELECT 1 FROM orders WHERE user_id=$1 AND payment_mode=$2
        AND stripe_subscription IS NOT NULL AND renewal_status NOT IN ('canceled','incomplete_expired')`,
        [req.user.id,config.mode])).rowCount) throw new ConflictException("Manage your existing subscription first.");
      if(config.live && (await c.query("SELECT 1 FROM subscriptions WHERE NOT test_access AND user_id=$1 AND plan_id!='trial' AND expires_at>now()",[req.user.id])).rowCount)
        throw new ConflictException("Your prepaid plan is still active. Subscribe after it expires.");
      const prior=(await c.query<Order>("SELECT * FROM orders WHERE user_id=$1 AND payment_mode=$2 AND status='pending'",[req.user.id,config.mode])).rows[0];
      if(prior) {
        if(config.stripe && !prior.recurring) throw new ConflictException("Cancel the old one-time checkout before subscribing.");
        if(prior.plan!==planId || prior.days!==days || prior.channel!==channel || prior.amount!==amount || prior.slots!==plan.viewers)
          throw new ConflictException("Resume or cancel your pending order first.");
        return prior;
      }
      return (await c.query<Order>(
        `INSERT INTO orders(id,user_id,plan,days,channel,amount,slots,payment_mode,checkout_email,recurring)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
        [randomUUID(),req.user.id,planId,days,channel,amount,plan.viewers,config.mode,req.user.email,config.stripe])).rows[0];
    });
    const path="/dashboard/billing?order="+order.id;
    if(config.mode==="dry_run") return {url:path,id:order.id};
    const stripe=this.stripe!;
    const base=new URL(path,process.env.APP_URL).href;
    // Keep creation and cancellation mutually exclusive. The order UUID survives
    // a timeout, so retries use the same Stripe idempotency key.
    const session=await this.tx(async c=>{
      const current=(await c.query<Order>("SELECT * FROM orders WHERE id=$1 FOR UPDATE",[order.id])).rows[0];
      if(current.status!=="pending") throw new ConflictException("This order is closed.");
      if(current.session_id) return this.retrieve(current.session_id);
      const s=await stripe.checkout.sessions.create({
        mode:"subscription",payment_method_types:["card"],customer_email:current.checkout_email || req.user.email,
        metadata:{order:order.id},client_reference_id:order.id,
        subscription_data:{metadata:{order:order.id}},
        line_items:[{quantity:1,price_data:{currency:"usd",unit_amount:order.amount,recurring:{interval:"day",interval_count:days},product_data:{
          name:plan.name,description:`Tier ${plan.tier} marketing plan for Kick channels.`,
        }}}],
        success_url:base,cancel_url:base+"&cancel=1",
      },{idempotencyKey:order.id}).catch(()=>{throw unavailable()});
      this.verify(current,s);
      await c.query("UPDATE orders SET session_id=$1,synced_at=now() WHERE id=$2",[s.id,order.id]);
      return s;
    });
    if(session.status!=="open" || !session.url) {
      await this.sync(order.id);
      return {url:path,id:order.id};
    }
    return {url:session.url,id:order.id};
  }

  private verify(order:Order,s:Stripe.Checkout.Session) {
    if(!s.id || (order.session_id && order.session_id!==s.id) ||
      s.metadata?.order!==order.id || s.client_reference_id!==order.id ||
      s.mode!==(order.recurring?"subscription":"payment") || s.currency!=="usd" || s.amount_total!==order.amount ||
      s.livemode!==config.live || order.payment_mode!==config.mode)
      throw new BadRequestException("Order mismatch.");
  }

  private async retrieve(id:string) {
    return this.stripe!.checkout.sessions.retrieve(id,{expand:["payment_intent.latest_charge"]})
      .catch(()=>{throw unavailable()});
  }

  private async reconcile(id:string,s:Stripe.Checkout.Session) {
    await this.tx(async c=>{
      const order=(await c.query<Order>("SELECT * FROM orders WHERE id=$1 FOR UPDATE",[id])).rows[0];
      if(!order || !order.session_id) throw new BadRequestException("Unknown checkout session.");
      this.verify(order,s);
      const intent=typeof s.payment_intent==="object" ? s.payment_intent : null;
      const charge=intent && typeof intent.latest_charge==="object" ? intent.latest_charge : null;
      const intentId=intent?.id || (typeof s.payment_intent==="string" ? s.payment_intent : null);
      if(order.payment_intent && intentId!==order.payment_intent) throw new BadRequestException("Payment mismatch.");
      await c.query("UPDATE orders SET synced_at=now(),sync_failed=false,payment_intent=coalesce($2,payment_intent) WHERE id=$1",[id,intentId]);
      if(s.status==="expired") {
        await c.query("UPDATE orders SET status='cancelled' WHERE id=$1 AND status='pending'",[id]);
        return;
      }
      if(s.status!=="complete" || s.payment_status!=="paid") return;
      const refunded=Math.max(order.refunded_amount,charge?.amount_refunded || 0);
      if(charge) await c.query("UPDATE orders SET refunded_amount=$2,disputed=$3 WHERE id=$1",[id,refunded,charge.disputed]);
      if(refunded>=order.amount) {
        await c.query("UPDATE orders SET status='refunded',paid_at=coalesce(paid_at,now()) WHERE id=$1",[id]);
        // A subscription can contain several prepaid orders. Remove this one only once.
        if(order.status==="paid") await c.query(`UPDATE subscriptions
          SET expires_at=least(expires_at,greatest(now(),expires_at-make_interval(days=>$2))),
              desired_state=CASE WHEN expires_at-make_interval(days=>$2)<=now() THEN 'paused' ELSE desired_state END
          WHERE id=(SELECT subscription_id FROM orders WHERE id=$1)`,[id,order.days]);
        return;
      }
      if(order.status!=="pending") return;
      if(!config.live) {
        await c.query("UPDATE orders SET status='test_paid',paid_at=now() WHERE id=$1",[id]);
        return;
      }
      await c.query("UPDATE users SET trial_used=true WHERE id=$1",[order.user_id]);
      await c.query("UPDATE subscriptions SET expires_at=now(),desired_state='paused' WHERE user_id=$1 AND plan_id='trial' AND expires_at>now()",[order.user_id]);
      const current=(await c.query(`SELECT id FROM subscriptions
        WHERE user_id=$1 AND plan_id=$2 AND expires_at>now() ORDER BY created_at DESC LIMIT 1 FOR UPDATE`,
        [order.user_id,order.plan])).rows[0];
      if(current) {
        await c.query("UPDATE subscriptions SET expires_at=expires_at+make_interval(days=>$2) WHERE id=$1",[current.id,order.days]);
        await c.query("UPDATE orders SET status='paid',paid_at=now(),subscription_id=$2 WHERE id=$1",[id,current.id]);
        await c.query("INSERT INTO events(subscription_id,message) VALUES($1,$2)",[current.id,`Plan extended by ${order.days} days.`]);
        return;
      }
      const subscription=randomUUID();
      await c.query(`INSERT INTO subscriptions(id,user_id,plan_id,channel,viewer_limit,target_viewers,expires_at)
        VALUES($1,$2,$3,$4,$5,$5,now()+make_interval(days=>$6))`,
        [subscription,order.user_id,order.plan,order.channel,order.slots,order.days]);
      await c.query("UPDATE orders SET status='paid',paid_at=now(),subscription_id=$2 WHERE id=$1",[id,subscription]);
      await c.query("INSERT INTO events(subscription_id,message) VALUES($1,'Payment confirmed. Plan activated and paused.')",[subscription]);
    });
  }

  private async recurring(order:Order,session:Stripe.Checkout.Session) {
    this.verify(order,session);
    const sid=typeof session.subscription==="string"?session.subscription:session.subscription?.id;
    if(session.status!=="complete") return this.reconcile(order.id,session);
    if(!sid) throw new BadRequestException("Missing subscription.");
    await this.tx(async c=>{
      const root=(await c.query<Order>("SELECT * FROM orders WHERE id=$1 FOR UPDATE",[order.id])).rows[0];
      if(root.stripe_subscription && root.stripe_subscription!==sid) throw new BadRequestException("Subscription mismatch.");
      const subscription=await this.stripe!.subscriptions.retrieve(sid,{expand:["latest_invoice"]});
      const item=subscription.items.data[0], price=item?.price;
      if(subscription.metadata.order!==root.id || subscription.livemode!==config.live ||
        subscription.items.data.length!==1 || item.quantity!==1 || price.unit_amount!==root.amount ||
        price.currency!=="usd" || price.recurring?.interval!=="day" || price.recurring.interval_count!==root.days)
        throw new BadRequestException("Subscription terms mismatch.");
      const latest=subscription.latest_invoice as Stripe.Invoice|null;
      const due=latest?.status==="open"?latest:null;
      await c.query(`UPDATE orders SET stripe_subscription=$2,renewal_status=$3,cancel_at_end=$4,
        period_end=to_timestamp($5),attempts=$6,next_attempt=to_timestamp($7),invoice_url=$8,
        synced_at=now(),sync_failed=false WHERE id=$1`,
        [root.id,sid,subscription.status,subscription.cancel_at_period_end,item.current_period_end,
         due?.attempt_count||0,due?.next_payment_attempt||null,due?.hosted_invoice_url||null]);
      // Fetch missing invoices oldest first, including periods missed while offline.
      const invoices:Stripe.Invoice[]=[];
      for await(const invoice of this.stripe!.invoices.list({subscription:sid,status:"paid",limit:10,expand:["data.payments"]})) {
        invoices.push(invoice);
        if((await c.query("SELECT 1 FROM orders WHERE stripe_invoice=$1",[invoice.id])).rowCount) break;
      }
      let access=root.subscription_id;
      const testAdmin=config.adminTestAccess && (await c.query(
        "SELECT is_admin FROM users WHERE id=$1 FOR UPDATE",[root.user_id])).rows[0]?.is_admin;
      const sandbox=testAdmin && !(await c.query(`SELECT 1 FROM subscriptions
        WHERE user_id=$1 AND NOT test_access AND expires_at>now()`,[root.user_id])).rowCount;
      for(const inv of invoices.reverse()) {
        const line=inv.lines.data[0];
        if(!inv.id || inv.livemode!==config.live || inv.currency!=="usd" || inv.amount_paid!==root.amount ||
          inv.status!=="paid" || inv.lines.data.length!==1 || !line || line.period.end-line.period.start!==root.days*86400)
          throw new BadRequestException("Invoice mismatch.");
        const payment=inv.payments?.data.find(p=>p.status==="paid")?.payment.payment_intent;
        const intent=typeof payment==="string"?payment:payment?.id;
        if(!intent) throw new BadRequestException("Missing invoice payment.");
        const existing=(await c.query<Order>("SELECT * FROM orders WHERE stripe_invoice=$1",[inv.id])).rows[0];
        const end=line.period.end;
        // A paid sandbox invoice may predate the development access feature.
        if(existing) {
          if(!sandbox || access || existing.status!=="test_paid" || existing.user_id!==root.user_id ||
             existing.payment_intent!==intent || subscription.status!=="active" || end*1000<=Date.now()) continue;
          const pi=await this.stripe!.paymentIntents.retrieve(intent,{expand:["latest_charge"]});
          const charge=pi.latest_charge;
          if(!charge || typeof charge==="string" || charge.livemode || !charge.paid || charge.refunded ||
             charge.disputed || charge.amount!==root.amount || charge.currency!=="usd") continue;
        }
        if(config.live || sandbox) {
          if(!access) {
            if(config.live) {
              await c.query("UPDATE users SET trial_used=true WHERE id=$1",[root.user_id]);
              await c.query("UPDATE subscriptions SET expires_at=now(),desired_state='paused' WHERE user_id=$1 AND plan_id='trial' AND expires_at>now()",[root.user_id]);
            }
            access=randomUUID();
            await c.query(`INSERT INTO subscriptions(id,user_id,plan_id,channel,viewer_limit,target_viewers,expires_at,test_access)
              VALUES($1,$2,$3,$4,$5,$5,to_timestamp($6),$7)`,[access,root.user_id,root.plan,root.channel,root.slots,end,!config.live]);
            if(root.stripe_invoice) await c.query("UPDATE orders SET subscription_id=$2 WHERE id=$1",[root.id,access]);
          } else {
            await c.query(`UPDATE subscriptions SET expires_at=greatest(expires_at,to_timestamp($2)),
              desired_state=CASE WHEN expires_at<=now() THEN 'paused' ELSE desired_state END
              WHERE id=$1 AND user_id=$3 AND test_access=$4`,[access,end,root.user_id,!config.live]);
          }
          await c.query("INSERT INTO events(subscription_id,message) VALUES($1,$2)",[access,
            config.live ? `Subscription paid for ${root.days} days.` : "Stripe test access activated for administrator."]);
        }
        if(existing) {
          await c.query("UPDATE orders SET subscription_id=$2 WHERE id=$1",[existing.id,access]);
          continue;
        }
        const paid=config.live?"paid":"test_paid";
        const at=inv.status_transitions.paid_at||inv.created;
        if(!root.stripe_invoice) {
          await c.query(`UPDATE orders SET status=$2,paid_at=to_timestamp($3),subscription_id=$4,
            stripe_invoice=$5,payment_intent=$6 WHERE id=$1`,[root.id,paid,at,access,inv.id,intent]);
          root.stripe_invoice=inv.id;
        } else {
          await c.query(`INSERT INTO orders(id,user_id,plan,days,channel,amount,slots,payment_mode,status,paid_at,
            subscription_id,stripe_invoice,payment_intent,renewal_of,period_end,created_at)
            VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,to_timestamp($10),$11,$12,$13,$14,to_timestamp($15),to_timestamp($10))`,
            [randomUUID(),root.user_id,root.plan,root.days,root.channel,root.amount,root.slots,config.mode,
             paid,at,access,inv.id,intent,root.id,end]);
        }
      }
      if(["canceled","incomplete_expired"].includes(subscription.status))
        await c.query("UPDATE orders SET status='cancelled' WHERE id=$1 AND status='pending'",[root.id]);
    });
  }

  @Post("renewal/:id/:action") @UseGuards(SessionGuard)
  async renewal(@Req() req:AuthRequest,@Param("id",ParseUUIDPipe) id:string,@Param("action") action:string) {
    const row=(await this.db.pool.query<Order>("SELECT * FROM orders WHERE id=$1 AND user_id=$2 AND payment_mode=$3",
      [id,req.user.id,config.mode])).rows[0];
    if(!this.stripe || !row?.stripe_subscription || !["stop","resume","refresh"].includes(action)) throw new NotFoundException();
    if(action!=="refresh") await this.stripe.subscriptions.update(row.stripe_subscription,
      {cancel_at_period_end:action==="stop"}).catch(()=>{throw unavailable()});
    await this.sync(id);
    return this.list(req);
  }

  private async checkCharge(order:Order) {
    if(!order.payment_intent || !this.stripe) return;
    const pi=await this.stripe.paymentIntents.retrieve(order.payment_intent,{expand:["latest_charge"]});
    const charge=pi.latest_charge;
    if(!charge || typeof charge==="string" || charge.livemode!==config.live || charge.amount!==order.amount ||
      charge.currency!=="usd") throw new BadRequestException("Charge mismatch.");
    await this.tx(async c=>{
      const full=charge.amount_refunded>=order.amount;
      const previous=(await c.query("SELECT status FROM orders WHERE id=$1 FOR UPDATE",[order.id])).rows[0];
      await c.query(`UPDATE orders SET refunded_amount=greatest(refunded_amount,$2),disputed=$3,
        status=CASE WHEN $4 THEN 'refunded' ELSE status END WHERE id=$1`,
        [order.id,charge.amount_refunded,charge.disputed,full]);
      if(full && ["paid","test_paid"].includes(previous.status) && order.subscription_id) {
        // A refund of a historical invoice must not revoke a later paid period.
        await c.query(`UPDATE subscriptions SET expires_at=now(),desired_state='paused'
          WHERE id=$1 AND expires_at>now() AND NOT EXISTS
          (SELECT 1 FROM orders WHERE subscription_id=$1 AND status IN ('paid','test_paid') AND paid_at>
            (SELECT paid_at FROM orders WHERE id=$2))`,[order.subscription_id,order.id]);
      }
    });
  }

  private async sync(id:string,cancel=false):Promise<void> {
    const order=(await this.db.pool.query<Order>("SELECT * FROM orders WHERE id=$1 AND payment_mode=$2",[id,config.mode])).rows[0];
    if(!order) throw new NotFoundException();
    if(!this.stripe) return;
    if(order.renewal_of) return this.checkCharge(order);
    if(!order.session_id) return;
    try {
      if(cancel && order.status==="pending")
        await this.stripe.checkout.sessions.expire(order.session_id).catch(()=>null);
      const session=await this.retrieve(order.session_id);
      if(order.recurring) await this.recurring(order,session);
      else await this.reconcile(id,session);
      if(cancel && session.status==="open") throw new ConflictException("Checkout is still open. Try cancelling again.");
    } catch(e) {
      await this.db.pool.query("UPDATE orders SET sync_failed=true,synced_at=now() WHERE id=$1",[id]);
      throw e;
    }
  }

  private async sweep() {
    if(this.syncing) return;
    this.syncing=true;
    try {
      const {rows}=await this.db.pool.query(`SELECT id FROM orders WHERE payment_mode=$1 AND session_id IS NOT NULL
        AND ((status='pending' AND (synced_at IS NULL OR synced_at<now()-interval '1 minute'))
          OR (stripe_subscription IS NOT NULL AND renewal_status NOT IN ('canceled','incomplete_expired')
            AND synced_at<now()-CASE WHEN period_end<now() OR renewal_status='past_due' THEN interval '5 minutes' ELSE interval '6 hours' END)
          OR (NOT recurring AND status IN ('paid','test_paid') AND paid_at>now()-interval '120 days'
            AND (synced_at IS NULL OR synced_at<now()-interval '1 day')))
        ORDER BY synced_at ASC NULLS FIRST LIMIT 15`,[config.mode]);
      for(const row of rows) await this.sync(row.id).catch(()=>console.warn("Payment sync failed for order",row.id));
    } finally { this.syncing=false; }
  }

  @Post("orders/:id/:action") @UseGuards(SessionGuard)
  async update(@Req() req:AuthRequest,@Param("id",ParseUUIDPipe) id:string,@Param("action") action:string) {
    const order=(await this.db.pool.query<Order>(
      "SELECT * FROM orders WHERE user_id=$1 AND id=$2 AND payment_mode=$3",[req.user.id,id,config.mode])).rows[0];
    if(!order || !["cancel","check","simulate","decline"].includes(action)) throw new NotFoundException();
    if(!config.enabled) throw new ServiceUnavailableException("Payments disabled.");
    if(action==="simulate" || action==="decline") {
      if(config.mode!=="dry_run") throw new NotFoundException();
      const paid=action==="simulate";
      await this.db.pool.query(`UPDATE orders SET status=$2,paid_at=CASE WHEN $3 THEN now() END,synced_at=now()
        WHERE id=$1 AND payment_mode='dry_run' AND status='pending'`,[id,paid?"test_paid":"failed",paid]);
    } else if(order.status==="pending") {
      if(action==="cancel" && !order.session_id) {
        const cancelled=await this.db.pool.query("UPDATE orders SET status='cancelled' WHERE id=$1 AND session_id IS NULL AND status='pending'",[id]);
        if(!cancelled.rowCount) await this.sync(id,true);
      } else if(order.session_id) await this.sync(id,action==="cancel");
    }
    return this.list(req);
  }

  @Post("webhook") @HttpCode(200)
  async webhook(@Body() raw:Buffer,@Headers("stripe-signature") signature:string) {
    if(!this.stripe || !config.webhook) throw new ServiceUnavailableException("Webhook disabled.");
    let event:Stripe.Event;
    try {
      event=this.stripe.webhooks.constructEvent(raw,signature,process.env.STRIPE_WEBHOOK_SECRET!);
    } catch { throw new BadRequestException("Invalid signature."); }
    if(event.livemode!==config.live) throw new BadRequestException("Wrong payment mode.");
    if(event.type.startsWith("checkout.session.")) {
      const session=event.data.object as Stripe.Checkout.Session;
      const id=session.metadata?.order;
      if(id && z.string().uuid().safeParse(id).success) {
        const row=(await this.db.pool.query<Order>("SELECT * FROM orders WHERE id=$1 AND payment_mode=$2",[id,config.mode])).rows[0];
        if(row) {
          this.verify(row,session);
          if(!row.session_id) throw new ServiceUnavailableException("Session not saved yet.");
          await this.sync(id);
        }
      }
    } else if(event.type.startsWith("invoice.") || event.type.startsWith("customer.subscription.")) {
      const obj=event.data.object as Stripe.Invoice & {subscription?:string};
      const parent=obj.parent?.subscription_details?.subscription;
      const sid=event.type.startsWith("customer.")?obj.id:typeof parent==="string"?parent:parent?.id||obj.subscription;
      if(sid) {
        const row=(await this.db.pool.query("SELECT id FROM orders WHERE stripe_subscription=$1 AND payment_mode=$2",[sid,config.mode])).rows[0];
        if(row) await this.sync(row.id);
      }
    } else if(event.type==="charge.refunded" || event.type.startsWith("charge.dispute.")) {
      const intent=(event.data.object as Stripe.Charge | Stripe.Dispute).payment_intent;
      const row=(await this.db.pool.query<Order>("SELECT * FROM orders WHERE payment_intent=$1 AND payment_mode=$2",
        [typeof intent==="string"?intent:intent?.id,config.mode])).rows[0];
      if(row) { if(row.stripe_invoice) await this.checkCharge(row); else await this.sync(row.id); }
    }
    return {received:true};
  }

  @Get("admin/orders") @UseGuards(SessionGuard,AdminGuard)
  async sales(@Query("q") q="",@Query("status") status="",@Query("page") page="1") {
    const offset=(z.coerce.number().int().min(1).max(100000).catch(1).parse(page)-1)*25;
    const {rows}=await this.db.pool.query(
      `SELECT ${fields},u.email,o.session_id,o.payment_intent FROM orders o JOIN users u ON u.id=o.user_id
       WHERE o.payment_mode=$1 AND ($2='' OR o.status=$2 OR ($2='attention' AND (o.sync_failed OR o.disputed)))
       AND concat_ws(' ',u.email,o.channel,o.id,o.session_id,o.payment_intent) ILIKE $3
       ORDER BY o.created_at DESC LIMIT 26 OFFSET $4`,[config.mode,status,"%"+q.slice(0,120)+"%",offset]);
    const stats=(await this.db.pool.query(`SELECT count(*)::int AS total,
      count(*) FILTER(WHERE status='pending')::int AS pending,
      count(*) FILTER(WHERE status IN ('paid','test_paid'))::int AS paid,
      coalesce(sum(amount-refunded_amount) FILTER(WHERE status IN ('paid','test_paid')),0)::text AS revenue
      FROM orders WHERE payment_mode=$1`,[config.mode])).rows[0];
    return {...config,stats,items:rows.slice(0,25),hasMore:rows.length>25};
  }

  @Post("admin/orders/:id/sync") @UseGuards(SessionGuard,AdminGuard)
  async syncOrder(@Param("id",ParseUUIDPipe) id:string) {
    if(!this.stripe) throw new BadRequestException("Stripe is disabled.");
    await this.sync(id);
    return {ok:true};
  }
}
