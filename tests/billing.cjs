// Run inside the backend container. No requests to Stripe.
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { Pool } = require("pg");
const db = new Pool({ connectionString: process.env.DATABASE_URL });
process.env.STRIPE_SECRET_KEY = "sk_test_fixture";
process.env.STRIPE_WEBHOOK_SECRET = randomUUID();
const { Billing } = require("./dist/billing");
const billing = new Billing({ pool: db });
const id = randomUUID(),
  email = id + "@example.test",
  req = { user: { id, email } };
(async () => {
  try {
    await db.query(
      "INSERT INTO users(id,email,password_hash,display_name) VALUES($1,$2,'disabled','Fixture')",
      [id, email],
    );
    let s;
    billing.stripe.checkout.sessions.create = async (p) => {
      s = {
        ...p,
        id: "cs_test_" + p.metadata.order,
        url: "https://checkout.stripe.com/",
        currency: "usd",
        amount_total: p.line_items[0].price_data.unit_amount,
        status: "complete",
        payment_status: "paid",
        livemode: false,
      };
      return s;
    };
    const cart = { planId: "mega", channel: "cart_test", days: 7 };
    await assert.rejects(billing.checkout(req, { ...cart, amount: 1 }));
    await billing.checkout(req, cart);
    assert.equal(s.amount_total, 800);
    const notify = async () => {
      const payload = JSON.stringify({
        type: "checkout.session.completed",
        data: { object: s },
      });
      const signature = billing.stripe.webhooks.generateTestHeaderString({
        payload,
        secret: process.env.STRIPE_WEBHOOK_SECRET,
      });
      return billing.webhook(Buffer.from(payload), signature);
    };
    await assert.rejects(billing.webhook(Buffer.from("{}"), "invalid"));
    s.amount_total = 1;
    await assert.rejects(notify());
    s.amount_total = 800;
    await Promise.all([notify(), notify()]);
    assert.equal((await billing.list(req)).orders[0].status, "test_paid");
    await billing.checkout(req, { ...cart, days: 30 });
    assert.equal(s.amount_total, 2400);
    billing.stripe.checkout.sessions.expire = async () => ({
      ...s,
      status: "expired",
      payment_status: "unpaid",
    });
    await billing.update(req, s.metadata.order, "cancel");
    assert.equal((await billing.list(req)).orders[0].status, "cancelled");
    await billing.checkout(req, cart);
    s.livemode = true;
    await Promise.all([notify(), notify()]);
    const subscriptions = await db.query(
      "SELECT desired_state FROM subscriptions WHERE user_id=$1",
      [id],
    );
    assert.deepEqual(subscriptions.rows, [{ desired_state: "paused" }]);
    console.log(
      "PASS: prices, signatures, amount mismatch, replay and cancellation",
    );
  } finally {
    await db.query("DELETE FROM users WHERE id=$1", [id]);
    await db.end();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
