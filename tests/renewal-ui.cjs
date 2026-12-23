const {chromium}=require(process.env.PLAYWRIGHT_MODULE||"playwright");
const assert=require("node:assert/strict");
const base=process.env.TEST_URL||"http://127.0.0.1:3100";
const user={id:"test",display_name:"Test"};
const sub={id:"sub",channel:"demo",plan_id:"mega",viewer_limit:100,expires_at:new Date(Date.now()+864000000).toISOString()};
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:["--no-sandbox"]});
 try {
  const page=await browser.newPage();
  page.setDefaultTimeout(5000);
  const plans=await (await page.request.get(base+"/api/plans")).json();
  let renewal={id:"test",plan:"mega",channel:"demo",days:7,amount:800,renewal_status:"active",period_end:sub.expires_at,cancel_at_end:false,attempts:0};
  await page.route("**/api/**",route=>{
    const path=new URL(route.request().url()).pathname;
    if(path.includes("/renewal/test/")) renewal.cancel_at_end=path.endsWith("stop");
    const endpoints={"/api/auth/me":user,"/api/plans":plans,
      "/api/dashboard":{user,subscriptions:[sub],events:[],support:{unread:0},worker:{online:true}},
      "/api/billing":{renewal,orders:[],live:true,enabled:true,mode:"stripe_live",environment:"production"}};
    return route.fulfill({json:endpoints[path.includes("/renewal/test/")?"/api/billing":path]||[]});
  });
  const click=name=>page.getByRole("button",{name,exact:true}).click();
  const panel=page.locator(".pay-page");
  for(const width of [1440,1024,390,320]){
    await page.setViewportSize({width,height:1450});
    await page.goto(base+"/dashboard/billing");
    await page.getByText("Next payment").waitFor();
    const check=async name=>{
      assert.ok(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth && el.getBoundingClientRect().right<=innerWidth));
      if(process.env.SCREENSHOT_DIR)await panel.screenshot({path:process.env.SCREENSHOT_DIR+"/"+name+"-"+width+".png"});
    };
    await check("plan");
    await click("Turn off auto-renewal");
    await page.getByText("Ends on").waitFor();
    await click("Resume auto-renewal");
    await page.getByText("Next payment").waitFor();
    renewal.attempts=2;renewal.next_attempt=new Date().toISOString();
    await page.reload();
    await page.getByText("Next retry").waitFor();
    await check("retry");
    renewal.attempts=0;
  }
  renewal=undefined;
  sub.expires_at=new Date(0).toISOString();
  await page.goto(base+"/dashboard/billing");
  await click("Buy again");
  await page.getByText("USD $24",{exact:true}).waitFor();
  console.log("Renewal UI passed");
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
