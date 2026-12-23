const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const base = process.env.TEST_URL || "http://127.0.0.1:3100";
const output = process.env.SCREENSHOT_DIR;
const user = {id:"test",display_name:"Test"};
const sub = {
  id:"demo",channel:"demo",plan_id:"trial",viewer_limit:200,target_viewers:100,
  desired_state:"running",status:"ramping",active_viewers:68,
  session_started_at:new Date(Date.now()-4520000).toISOString(),
  runtime_at:new Date().toISOString(),expires_at:new Date(Date.now()+86400000).toISOString(),
  start_delay_seconds:0,ramp_seconds:600,ramp_start_percent:50,ramp_end_percent:50,fluctuation_percent:5
};
const worker = {online:true};
const profile = {
  slug:"demo",name:"Demo",features:[],recent:[],chat:[],updated:Date.now(),
  stream:{title:"Test stream",viewers:1200}
};
(async()=>{
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:["--no-sandbox"]});
  try {
    const page = await browser.newPage({viewport:{width:1440,height:950}});
    page.setDefaultTimeout(5000);
    const errors = [];
    page.on("pageerror",error=>errors.push(error.message));
    await page.route("https://player.kick.com/**",r=>r.fulfill({body:"Preview"}));
    const samples=Array.from({length:180},(_,i)=>({created_at:new Date(Date.now()-(179-i)*15000).toISOString(),active_viewers:Math.round(Math.min(i,65)+4*Math.sin(i/3)),observed_viewers:Math.round(Math.min(i,65)+35+9*Math.sin(i/5))}));
    await page.route("**/api/**",route=>{
      const routes = {
        "/api/subscriptions/demo/samples":route.request().url().includes("since=")?samples.slice(-1):samples,
        "/api/auth/me":user,
        "/api/plans":{plans:[]},
        "/api/dashboard":{user,support:{unread:0},subscriptions:[sub],events:[],worker},
        "/api/kick/demo":profile
      };
      return route.fulfill({json:routes[new URL(route.request().url()).pathname]||[]});
    });
    if(output) fs.mkdirSync(output,{recursive:true});
    await page.goto(base+"/dashboard");
    const panel=page.locator(".overview-history");
    const map=panel.locator(".worker-map");
    await panel.locator(".trace").waitFor();
    assert.equal(await map.locator(".orbit-on").count(),68);
    for(const width of [1440,1120,1024,390,320]) {
      await page.setViewportSize({width,height:1600});
      await panel.evaluate(el=>el.scrollIntoView({block:"center",behavior:"instant"}));
      await page.waitForTimeout(200);
      assert.ok(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth));
      const chart=await panel.locator(".timeline").boundingBox(), box=await map.boundingBox();
      if(width>=1120)assert.ok(chart.width/box.width>1.49 && chart.width/box.width<1.51);
      else if(width<800)assert.ok(box.y>=chart.y+chart.height);
      if(output)await panel.screenshot({path:output+"/workers-"+width+".png"});
    }
    assert.equal(await map.locator("button,input").count(),0);
    await panel.locator(".trace").hover();
    await panel.locator(".readout").waitFor();
    await map.getByText("Live",{exact:true}).waitFor();
    assert.equal(await map.locator(".orbit-on").count(),68);
    sub.active_viewers=78;
    await map.getByText("78",{exact:true}).waitFor();
    assert.equal(await map.locator(".orbit-on").count(),78);
    assert.deepEqual(errors,[]);
    console.log("Worker map passed");
  } finally {await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
