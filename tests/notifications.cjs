// docker compose exec -T backend node < tests/notifications.cjs
const assert=require("node:assert/strict");
const {Client}=require("pg");
const {randomUUID}=require("node:crypto");
const sent=[];
Object.assign(process.env,{
  DISCORD_WEBHOOK_URL:"https://discord.com/api/webhooks/123/fake",
  ADMIN_NOTIFICATION_EMAIL:"team@example.com",SMTP_HOST:"localhost",SMTP_FROM:"test@example.com"
});
global.fetch=async (url,options)=>{
  const body=JSON.parse(options.body);
  assert.deepEqual(body.allowed_mentions.parse,[]);
  sent.push(body.content);
  return new Response(null,{status:204});
};
require("nodemailer").createTransport=()=>({sendMail:async m=>sent.push(m.text)});
const {Notifications}=require("./dist/notifications");
const {AdminController}=require("./dist/admin.controller");
(async()=>{
  const pool=new Client({connectionString:process.env.DATABASE_URL});
  await pool.connect();
  try {
    await pool.query("BEGIN");
    for (const table of ["orders","notification_settings","notification_queue"])
      await pool.query(`CREATE TEMP TABLE ${table} (LIKE public.${table} INCLUDING ALL)`);
    await pool.query(`INSERT INTO notification_settings(kind) SELECT kind FROM public.notification_settings;
      CREATE TRIGGER notify_order AFTER INSERT OR UPDATE OF status ON orders
      FOR EACH ROW EXECUTE FUNCTION queue_order_notification()`);
    const worker=new Notifications({pool}), admin=new AdminController({pool});
    const id=randomUUID();
    async function add(status,mode,renewal=null) {
      await pool.query(`INSERT INTO orders(id,user_id,plan,days,amount,channel,slots,status,payment_mode,renewal_of)
        VALUES($1,$2,'Pro',30,1999,'demo',50,$3,$4,$5)`,
        [status==="pending"?id:randomUUID(),randomUUID(),status,mode,renewal]);
    }
    await add("pending","stripe_live");
    for (const medium of ["discord","email"]) for (const kind of ["purchase","renewal","refund"])
      await admin.toggleNotification({kind,medium,enabled:true});
    await add("test_paid","dry_run");
    for(const status of ["paid","paid","refunded"])
      await pool.query("UPDATE orders SET status=$1 WHERE id=$2",[status,id]);
    await add("paid","stripe_live",id);
    for(let i=0;i<7;i++) await worker.tick();
    assert.equal(sent.length,6);
    for(const label of ["New purchase","Full refund","Subscription renewed"])
      assert.equal(sent.filter(m=>m.includes(label)&&m.includes("$19.99")).length,2);
    console.log("Admin notifications passed");
  } finally {await pool.query("ROLLBACK");await pool.end()}
})().catch(e=>{console.error(e);process.exitCode=1});
