const {chromium}=require(process.env.PLAYWRIGHT_MODULE||"playwright");
const assert=require("node:assert/strict");
const base=process.env.TEST_URL||"http://127.0.0.1:3100";
const user={id:"test",display_name:"Test",is_admin:true};
const sub={id:"test-sub",channel:"demo",plan_id:"egg",viewer_limit:25,target_viewers:25,active_viewers:0,
  expires_at:new Date(Date.now()+86400000).toISOString(),test_access:true,status:"paused",desired_state:"paused",
  start_delay_seconds:0,ramp_seconds:300,ramp_start_percent:50,ramp_end_percent:50,fluctuation_percent:5};
const expired={...sub,id:"prev",plan_id:"mega",test_access:false,status:"expired",expires_at:new Date(0).toISOString()};
(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:["--no-sandbox"]});
  try {
    const page=await browser.newPage();
    page.setDefaultTimeout(5000);
    const plans=await (await page.request.get(base+"/api/plans")).json();
    const actions=[];
    await page.route("**/api/**",route=>{
      const req=route.request(),path=new URL(req.url()).pathname;
      if(req.method()==="PATCH" && path==="/api/subscriptions/test-sub"){
        sub.desired_state=req.postDataJSON().desiredState;
        sub.status=sub.desired_state;
        actions.push(sub.desired_state);
        return route.fulfill({json:sub});
      }
      const endpoints={"/api/auth/me":user,"/api/plans":plans,
        "/api/dashboard":{user,subscriptions:user.is_admin?[expired,sub]:[expired],events:[],support:{unread:0,waiting:0},worker:{online:true}},
        "/api/billing":{orders:[],mode:"stripe_test",enabled:true,environment:"development",
          renewal:{plan:"egg",days:7,amount:300,channel:"demo",has_access:user.is_admin,renewal_status:"active",period_end:sub.expires_at,attempts:0}},
        "/api/kick/demo":{slug:"demo",name:"Demo",features:[],recent:[],chat:[],updated:Date.now()}};
      return route.fulfill({json:endpoints[path]||[]});
    });
    await page.goto(base+"/dashboard/billing");
    await page.getByText("Open Viewer engine",{exact:true}).click();
    await page.getByRole("button",{name:"Start engine"}).click();
    await page.getByRole("button",{name:"Pause engine"}).click();
    assert.deepEqual(actions,["running","paused"]);
    user.is_admin=false;
    await page.goto(base+"/dashboard/billing");
    await page.getByText("Test only",{exact:true}).waitFor();
    assert.equal(await page.getByText("Open Viewer engine",{exact:true}).count(),0);
    await page.goto(base+"/dashboard/viewers");
    await page.getByText("Check billing",{exact:true}).waitFor();
    assert.equal(await page.getByRole("button",{name:"Start engine"}).count(),0);
    console.log("PASS access, expired plan fallback, start/pause, test-only role");
  } finally {await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1});
