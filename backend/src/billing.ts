import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  Headers,
  HttpCode,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  ServiceUnavailableException,
  UseGuards,
} from "@nestjs/common";
import Stripe from "stripe";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { Database } from "./database";
import { AuthRequest, SessionGuard } from "./auth";
import { availability, plans } from "./catalog";

@Controller("api/billing")
export class Billing {
  private stripe = availability.payments
    ? new Stripe(process.env.STRIPE_SECRET_KEY!, {
        timeout: 10000,
        maxNetworkRetries: 1,
      })
    : null;
  constructor(private db: Database) {}
  private client() {
    if (!this.stripe)
      throw new ServiceUnavailableException(
        "Stripe checkout is not configured.",
      );
    return this.stripe;
  }
  @Get()
  @UseGuards(SessionGuard)
  async list(@Req() req: AuthRequest) {
    const orders = (
      await this.db.pool.query(
        "SELECT id,plan,days,amount,channel,status,created_at FROM orders WHERE user_id=$1 ORDER BY created_at DESC LIMIT 25",
        [req.user.id],
      )
    ).rows;
    return {
      enabled: !!this.stripe,
      test: process.env.STRIPE_SECRET_KEY?.startsWith("sk_test_"),
      orders,
    };
  }
  @Post("checkout")
  @UseGuards(SessionGuard)
  async checkout(@Req() req: AuthRequest, @Body() body: unknown) {
    const stripe = this.client();
    const input = z
      .object({
        planId: z.string(),
        days: z.union([z.literal(7), z.literal(30)]),
        channel: z
          .string()
          .trim()
          .toLowerCase()
          .regex(/^[a-z0-9_][a-z0-9_-]{1,24}$/),
      })
      .strict()
      .safeParse(body);
    if (!input.success)
      throw new BadRequestException("Check your plan, duration and channel.");
    const { planId, days, channel } = input.data;
    const plan = plans.find((p) => p.id === planId);
    if (!plan) throw new BadRequestException("Unknown plan.");
    const amount = 100 * (days === 7 ? plan.weekly : plan.price);
    const c = await this.db.pool.connect();
    let order;
    try {
      await c.query("BEGIN");
      await c.query("SELECT id FROM users WHERE id=$1 FOR UPDATE", [
        req.user.id,
      ]);
      const active = await c.query(
        "SELECT id FROM subscriptions WHERE user_id=$1 AND plan_id!='trial' AND expires_at>now()",
        [req.user.id],
      );
      if (active.rowCount)
        throw new ConflictException("You already have an active paid plan.");
      order = (
        await c.query(
          "SELECT * FROM orders WHERE user_id=$1 AND status='pending'",
          [req.user.id],
        )
      ).rows[0];
      if (
        order &&
        (order.plan !== planId ||
          order.days !== days ||
          order.channel !== channel ||
          order.amount !== amount)
      )
        throw new ConflictException(
          "Resume or cancel the pending order first.",
        );
      if (!order)
        order = (
          await c.query(
            "INSERT INTO orders(id,user_id,plan,days,channel,amount,slots) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *",
            [
              randomUUID(),
              req.user.id,
              planId,
              days,
              channel,
              amount,
              plan.viewers,
            ],
          )
        ).rows[0];
      await c.query("COMMIT");
    } catch (e) {
      await c.query("ROLLBACK");
      throw e;
    } finally {
      c.release();
    }
    const base =
      new URL("/dashboard/billing", process.env.APP_URL).href +
      "?order=" +
      order.id;
    if (order.session_id) {
      const existing = await stripe.checkout.sessions.retrieve(
        order.session_id,
      );
      if (existing.status === "open" && existing.url)
        return { url: existing.url };
      await this.reconcile(existing);
      throw new ConflictException("Order updated. Check your order history.");
    }
    const session = await stripe.checkout.sessions
      .create(
        {
          mode: "payment",
          payment_method_types: ["card"],
          customer_email: req.user.email,
          metadata: { order: order.id },
          client_reference_id: order.id,
          line_items: [
            {
              quantity: 1,
              price_data: {
                currency: "usd",
                unit_amount: amount,
                product_data: {
                  name: "kickZILLA " + plan.name + " · " + days + " days",
                  description:
                    plan.viewers + " viewer connections · " + channel,
                },
              },
            },
          ],
          success_url: base,
          cancel_url: base + "&cancel=1",
        },
        { idempotencyKey: order.id },
      )
      .catch(() => {
        throw new ServiceUnavailableException(
          "Stripe could not open checkout. Retry your pending order.",
        );
      });
    const result = await this.db.pool.query(
      "UPDATE orders SET session_id=$1 WHERE id=$2 AND status='pending' AND (session_id IS NULL OR session_id=$1)",
      [session.id, order.id],
    );
    if (!result.rowCount || !session.url)
      throw new ConflictException("Check your order history.");
    return { url: session.url };
  }
  private async reconcile(s: Stripe.Checkout.Session) {
    const c = await this.db.pool.connect();
    try {
      await c.query("BEGIN");
      const order = (
        await c.query("SELECT * FROM orders WHERE session_id=$1 FOR UPDATE", [
          s.id,
        ])
      ).rows[0];
      if (
        !order ||
        order.id !== s.metadata?.order ||
        s.client_reference_id !== order.id ||
        s.mode !== "payment" ||
        s.amount_total !== order.amount ||
        s.currency !== "usd"
      )
        throw new BadRequestException("Order mismatch.");
      if (
        order.status === "pending" &&
        s.payment_status === "paid" &&
        s.status === "complete"
      ) {
        if (!s.livemode) {
          await c.query(
            "UPDATE orders SET status='test_paid',paid_at=now() WHERE id=$1",
            [order.id],
          );
          await c.query("COMMIT");
          return;
        }
        await c.query("UPDATE users SET trial_used=true WHERE id=$1", [
          order.user_id,
        ]);
        const id = randomUUID();
        await c.query(
          "UPDATE subscriptions SET expires_at=now(),desired_state='paused' WHERE user_id=$1 AND plan_id='trial' AND expires_at>now()",
          [order.user_id],
        );
        await c.query(
          "INSERT INTO subscriptions(id,user_id,plan_id,channel,viewer_limit,target_viewers,expires_at) VALUES($1,$2,$3,$4,$5,$5,now()+make_interval(days=>$6))",
          [
            id,
            order.user_id,
            order.plan,
            order.channel,
            order.slots,
            order.days,
          ],
        );
        await c.query(
          "UPDATE orders SET status='paid',paid_at=now(),subscription_id=$1 WHERE id=$2",
          [id, order.id],
        );
        await c.query(
          "INSERT INTO events(subscription_id,message) VALUES($1,'Payment confirmed. Plan activated and paused.')",
          [id],
        );
      } else if (s.status === "expired")
        await c.query(
          "UPDATE orders SET status='cancelled' WHERE id=$1 AND status='pending'",
          [order.id],
        );
      await c.query("COMMIT");
    } catch (e) {
      await c.query("ROLLBACK");
      throw e;
    } finally {
      c.release();
    }
  }
  @Post("orders/:id/:action")
  @UseGuards(SessionGuard)
  async update(
    @Req() req: AuthRequest,
    @Param("id", ParseUUIDPipe) id: string,
    @Param("action") action: string,
  ) {
    const stripe = this.client();
    const o = (
      await this.db.pool.query(
        "SELECT * FROM orders WHERE user_id=$1 AND id=$2",
        [req.user.id, id],
      )
    ).rows[0];
    if (!o || !["check", "cancel"].includes(action))
      throw new NotFoundException();
    if (o.status === "pending") {
      if (!o.session_id) {
        if (action === "cancel")
          await this.db.pool.query(
            "UPDATE orders SET status='cancelled' WHERE id=$1 AND session_id IS NULL AND status='pending'",
            [id],
          );
      } else {
        const session = await (action === "cancel"
          ? stripe.checkout.sessions
              .expire(o.session_id)
              .catch(() => stripe.checkout.sessions.retrieve(o.session_id))
          : stripe.checkout.sessions.retrieve(o.session_id));
        await this.reconcile(session);
      }
    }
    return this.list(req);
  }
  @Post("webhook")
  @HttpCode(200)
  async webhook(
    @Body() raw: Buffer,
    @Headers("stripe-signature") signature: string,
  ) {
    const stripe = this.client();
    let event;
    try {
      event = stripe.webhooks.constructEvent(
        raw,
        signature,
        process.env.STRIPE_WEBHOOK_SECRET!,
      );
    } catch {
      throw new BadRequestException("Invalid signature.");
    }
    if (
      event.type === "checkout.session.completed" ||
      event.type === "checkout.session.expired" ||
      event.type === "checkout.session.async_payment_succeeded"
    ) {
      if (event.data.object.metadata?.order)
        await this.reconcile(event.data.object);
    }
    return { received: true };
  }
}
