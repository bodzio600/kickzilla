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
const cart={recurring:true,planId:"mega",channel:"cart_test",days:7};
async function run(live,admin=false) {
  Object.assign(process.env,{APP_ENV:live?"production":"development",COOKIE_SECURE:"true",
    PAYMENT_MODE:live?"stripe_live":"stripe_test",APP_URL:"https://example.test",
    STRIPE_SECRET_KEY:live?"sk_live_fixture":"sk_test_fixture",STRIPE_WEBHOOK_SECRET:"whsec_"+randomUUID()});
  for(const name of ["billing","payment-config","catalog"])delete require.cache[require.resolve("./dist/"+name)];
  const {Billing}=require("./dist/billing");
  const billing=new Billing({pool:db});
  const id=randomUUID(),email=id+"@example.test",req={user:{id,email,is_admin:admin}};
  const sessions=billing.stripe.checkout.sessions;
  let s,created=0;
  sessions.create=async (params,opts)=>{
    created++;
    assert.equal(params.mode,"subscription");
    assert.deepEqual(params.line_items[0].price_data.product_data,{
      name:"Mega Kaiju",description:"Tier 2 marketing plan for Kick channels."
    });
    assert.deepEqual(params.line_items[0].price_data.recurring,{interval:"day",interval_count:created===1?7:30});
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
    if(admin) await db.query("UPDATE users SET is_admin=true WHERE id=$1",[id]);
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
    const now=Math.floor(Date.now()/1000), interval=86400*30;
    s.subscription="sub_"+randomUUID();
    const item={quantity:1,price:s.line_items[0].price_data,current_period_end:now+interval};
    const sub={id:s.subscription,livemode:live,metadata:s.subscription_data.metadata,items:{data:[item]},
      status:"active",cancel_at_period_end:false};
    const invoice=start=>({id:"in_"+randomUUID(),amount_paid:2400,currency:"usd",livemode:live,
      status:"paid",status_transitions:{paid_at:start},lines:{data:[{period:{start,end:start+interval}}]},
      payments:{data:[{status:"paid",payment:{payment_intent:"pi_"+randomUUID()}}]}});
    const invoices=[invoice(now)];
    sub.latest_invoice=invoices[0];
    billing.stripe.subscriptions.retrieve=async()=>sub;
    billing.stripe.subscriptions.update=async(_,params)=>Object.assign(sub,params);
    billing.stripe.invoices.list=async function*(){yield* invoices};
    await Promise.all([notify(),notify(),billing.update(req,s.metadata.order,"check")]);
    const history=()=>billing.list(req);
    const expiry=async()=> (await db.query("SELECT expires_at FROM subscriptions WHERE user_id=$1",[id])).rows[0]?.expires_at.getTime();
    assert.equal((await history()).orders[0].status,live?"paid":"test_paid");
    assert.equal(await expiry(),live||admin?(now+interval)*1000:undefined);
    assert.equal((await history()).renewal.has_access,live||admin);
    if(admin) {
      const session=(await db.query("SELECT * FROM subscriptions WHERE user_id=$1",[id])).rows[0];
      assert.equal(session.test_access,true);
      assert.equal(session.desired_state,"paused");
      const {AppController}=require("./dist/app.controller");
      const c=await db.connect();
      try {
        // Keep start/pause uncommitted so no worker can pick up the fixture.
        await c.query("BEGIN");
        const app=new AppController({pool:{connect:async()=>({release(){},query:(sql,values)=>
          ["BEGIN","COMMIT","ROLLBACK"].includes(sql)?Promise.resolve():c.query(sql,values)})}});
        await assert.rejects(app.update({user:{id:randomUUID(),is_admin:true}},session.id,{desiredState:"running"}));
        await assert.rejects(app.update({user:{id,is_admin:false}},session.id,{desiredState:"running"}));
        assert.equal((await app.update(req,session.id,{desiredState:"running"})).desired_state,"running");
        assert.equal((await app.update(req,session.id,{desiredState:"paused"})).desired_state,"paused");
        await c.query("UPDATE users SET is_admin=false WHERE id=$1",[id]);
        await assert.rejects(app.update(req,session.id,{desiredState:"running"}));
      } finally {await c.query("ROLLBACK");c.release()}
    }
    await assert.rejects(billing.checkout(req,cart));
    await assert.rejects(billing.renewal({user:{id:randomUUID()}},s.metadata.order,"stop"));
    await billing.renewal(req,s.metadata.order,"stop");
    assert.equal((await history()).renewal.cancel_at_end,true);
    await billing.renewal(req,s.metadata.order,"resume");
    assert.equal((await history()).renewal.cancel_at_end,false);
    const event={parent:{subscription_details:{subscription:s.subscription}}};
    sub.status="past_due";
    sub.latest_invoice={status:"open",attempt_count:3,next_payment_attempt:now+86400};
    await notify("invoice.payment_failed",event);
    assert.equal((await history()).renewal.attempts,3);
    assert.equal(await expiry(),live||admin?(now+interval)*1000:undefined);
    invoices.unshift(invoice(now+interval));
    item.current_period_end+=interval;
    sub.latest_invoice=invoices[0];sub.status="active";
    await Promise.all([notify("invoice.paid",event),notify("invoice.paid",event)]);
    assert.equal(await expiry(),live||admin?(now+2*interval)*1000:undefined);
    assert.equal((await history()).orders.filter(o=>o.status.endsWith("paid")).length,2);
    const intent=invoices[0].payments.data[0].payment.payment_intent;
    const charge={livemode:live,currency:"usd",amount:2400,amount_refunded:100,disputed:false};
    billing.stripe.paymentIntents.retrieve=async()=>({latest_charge:charge});
    await notify("charge.refunded",{payment_intent:intent});
    assert.equal((await history()).orders[0].refunded_amount,100);
    charge.amount_refunded=2400;
    await notify("charge.refunded",{payment_intent:intent});
    await notify("charge.refunded",{payment_intent:intent});
    assert.equal((await history()).orders[0].status,"refunded");
    assert.equal((await history()).renewal.has_access,false);
    sub.status="canceled";
    await notify("customer.subscription.deleted",sub);
    assert.equal((await history()).renewal,undefined);
    console.log("PASS",live?"mock live":admin?"mock admin test + engine controls":"mock test","checkout, session validation, signatures, replay, ownership, cancellation, refunds");
  } finally {await db.query("DELETE FROM users WHERE id=$1",[id]);}
}
run(false).then(()=>run(false,true)).then(()=>run(true)).catch(e=>{console.error(e);process.exitCode=1}).finally(()=>db.end());
