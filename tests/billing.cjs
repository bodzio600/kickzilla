// Run in the backend container. External requests are never made.
const assert=require("node:assert/strict");
const {randomUUID}=require("node:crypto");
const {Pool}=require("pg");
const db=new Pool({connectionString:process.env.DATABASE_URL});
const {paymentConfig}=require("./dist/payment-config");
assert.equal(paymentConfig({APP_ENV:"production",PAYMENT_MODE:"dry_run"}).enabled,false);
assert.equal(paymentConfig({APP_ENV:"development",PAYMENT_MODE:"stripe_live",STRIPE_SECRET_KEY:"sk_live_fixture"}).enabled,false);
assert.equal(paymentConfig({APP_ENV:"production",PAYMENT_MODE:"stripe_live",STRIPE_SECRET_KEY:"sk_test_fixture"}).enabled,false);
assert.equal(paymentConfig({APP_ENV:"production",PAYMENT_MODE:"stripe_live",STRIPE_SECRET_KEY:"sk_live_fixture"}).enabled,false);
const cart={planId:"mega",channel:"cart_test",days:7};
async function run(live) {
  Object.assign(process.env,{APP_ENV:live?"production":"development",COOKIE_SECURE:"true",
    PAYMENT_MODE:live?"stripe_live":"stripe_test",APP_URL:"https://example.test",
    STRIPE_SECRET_KEY:live?"sk_live_fixture":"sk_test_fixture",STRIPE_WEBHOOK_SECRET:"whsec_"+randomUUID()});
  for(const name of ["billing","payment-config","catalog"])delete require.cache[require.resolve("./dist/"+name)];
  const {Billing}=require("./dist/billing");
  const billing=new Billing({pool:db});
  const id=randomUUID(),email=id+"@example.test",req={user:{id,email}};
  const sessions=billing.stripe.checkout.sessions;
  let s,created=0;
  sessions.create=async (params,opts)=>{
    created++;
    assert.equal(opts.idempotencyKey,params.metadata.order);
    s={...params,id:"cs_"+randomUUID(),livemode:live,url:"https://checkout.stripe.com/",
      currency:"usd",amount_total:params.line_items[0].price_data.unit_amount,status:"open",payment_status:"unpaid"};
    return s;
  };
  sessions.retrieve=async sid=>{assert.equal(sid,s.id);return s};
  sessions.expire=async ()=>{s.status="expired";return s};
  const notify=async(type="checkout.session.completed",obj=s)=>{
    const payload=JSON.stringify({id:"evt_"+randomUUID(),type,livemode:live,data:{object:obj}});
    const signature=billing.stripe.webhooks.generateTestHeaderString({payload,secret:process.env.STRIPE_WEBHOOK_SECRET});
    return billing.webhook(Buffer.from(payload),signature);
  };
  try {
    await db.query("INSERT INTO users(id,email,password_hash,display_name) VALUES($1,$2,'disabled','Fixture')",[id,email]);
    await assert.rejects(billing.checkout(req,{...cart,amount:1}));
    await Promise.all([billing.checkout(req,cart),billing.checkout(req,cart)]);
    assert.equal(created,1);
    assert.equal(s.amount_total,800);
    await assert.rejects(billing.checkout(req,{...cart,days:30}));
    await assert.rejects(billing.update(req,s.metadata.order,"simulate"));
    await assert.rejects(billing.update({user:{id:randomUUID()}},s.metadata.order,"cancel"));
    await billing.update(req,s.metadata.order,"cancel");
    assert.equal((await billing.list(req)).orders[0].status,"cancelled");
    await billing.checkout(req,{...cart,days:30});
    assert.equal(s.amount_total,2400);
    await assert.rejects(billing.webhook(Buffer.from("{}"),"invalid"));
    for(const wrong of [{amount_total:1},{currency:"eur"},{livemode:!live},{id:"cs_wrong"},{client_reference_id:"wrong"}])
      await assert.rejects(notify("checkout.session.completed",{...s,...wrong}));
    await notify();
    assert.equal((await billing.list(req)).orders[0].status,"pending");
    s.status="complete";s.payment_status="paid";
    s.payment_intent={id:"pi_"+randomUUID(),latest_charge:{disputed:false,amount_refunded:0}};
    await Promise.all([notify(),notify(),billing.update(req,s.metadata.order,"check")]);
    assert.equal((await billing.list(req)).orders[0].status,live?"paid":"test_paid");
    const subs=await db.query("SELECT desired_state FROM subscriptions WHERE user_id=$1",[id]);
    assert.deepEqual(subs.rows,live?[{desired_state:"paused"}]:[]);
    if(live)await assert.rejects(billing.checkout(req,cart));
    s.payment_intent.latest_charge.amount_refunded=100;
    await notify("charge.refunded",{payment_intent:s.payment_intent.id});
    assert.equal((await billing.list(req)).orders[0].refunded_amount,100);
    s.payment_intent.latest_charge.amount_refunded=2400;
    await notify("charge.refunded",{payment_intent:s.payment_intent.id});
    await notify();
    assert.equal((await billing.list(req)).orders[0].status,"refunded");
    assert.equal((await db.query("SELECT id FROM subscriptions WHERE user_id=$1 AND expires_at>now()",[id])).rowCount,0);
    console.log("PASS",live?"mock live":"mock test","checkout, session validation, signatures, replay, ownership, cancellation, refunds");
  } finally {await db.query("DELETE FROM users WHERE id=$1",[id]);}
}
run(false).then(()=>run(true)).catch(e=>{console.error(e);process.exitCode=1}).finally(()=>db.end());
