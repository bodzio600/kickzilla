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
    await page.route("**/api/**",route=>{
      const routes = {
        "/api/auth/me":user,
        "/api/plans":{plans:[]},
        "/api/dashboard":{user,support:{unread:0},subscriptions:[sub],events:[],worker},
        "/api/kick/demo":profile
      };
      return route.fulfill({json:routes[new URL(route.request().url()).pathname]||[]});
    });
    const panel = page.locator(".monitor");
    if(output) fs.mkdirSync(output,{recursive:true});
    const check = async (name,widths)=>{
      for (const width of widths) {
        await page.setViewportSize({width,height:950});
        await panel.evaluate(el=>el.scrollIntoView({block:"center"}));
        await page.waitForTimeout(300);
        assert.equal(await panel.evaluate(el=>el.scrollWidth-el.clientWidth),0);
        assert.equal(await panel.evaluate(el=>el.getBoundingClientRect().right<=innerWidth),true);
        if(output) await panel.screenshot({path:output+"/"+name+"-"+width+".png"});
      }
    };
    await page.goto(base+"/dashboard/viewers");
    const settings = page.locator("#viewer-controls");
    async function checkHeaders(label,tone){
      const status=panel.locator(".engine-status");
      await status.waitFor();
      assert.equal(await settings.locator(".engine-status").count(),0);
      assert.equal(await status.textContent(),label);
      assert.equal(await status.getAttribute("data-tone"),tone);
      assert.ok(await status.evaluate(el=>el.parentElement.scrollWidth<=el.parentElement.clientWidth));
      if(page.viewportSize().width>1020) {
        const headers=await page.locator(".engine-header").evaluateAll(items=>items.map(el=>el.getBoundingClientRect().bottom));
        assert.equal(headers[0],headers[1]);
      }
    }
    for (const width of [1440,1024,390,320]) {
      await page.setViewportSize({width,height:950});
      await settings.waitFor();
      await checkHeaders("Connecting","blue");
      await settings.evaluate(el=>el.scrollIntoView({block:"center",behavior:"instant"}));
      assert.ok(await settings.evaluate(el=>el.scrollWidth<=el.clientWidth && el.getBoundingClientRect().right<=innerWidth));
      if(output) await settings.screenshot({path:output+"/settings-"+width+".png"});
    }
    await page.setViewportSize({width:1440,height:950});
    await panel.getByText("68%").waitFor();
    if(output) {
      await page.locator(".engine-layout").evaluate(el=>el.scrollIntoView({block:"center",behavior:"instant"}));
      const {x,y,width}=await page.locator(".engine-layout").boundingBox();
      await page.screenshot({path:output+"/headers.png",clip:{x,y,width,height:88}});
    }
    assert.match(await panel.locator(".session-time strong").innerText(),/^01:15:/);
    const toggle=panel.getByRole("switch");
    await toggle.click();
    assert.equal(await toggle.getAttribute("aria-checked"),"true");
    await check("joining",[1440,1024,768,390,320]);
    const card=page.locator(".kick-profile");
    const preview=card.getByRole("button",{name:"Preview stream"});
    await preview.click();
    assert.match(await card.locator("iframe").getAttribute("src"),/kick.com\/demo/);
    for (const width of [1440,390,320]) {
      await page.setViewportSize({width,height:950});
      await page.waitForTimeout(300);
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      if(output) await card.screenshot({path:output+"/preview-"+width+".png"});
    }
    await preview.click();
    assert.equal(await card.locator("iframe").count(),0);
    await toggle.click();
    Object.assign(sub,{status:"paused",desired_state:"paused",session_started_at:null,runtime_at:null,active_viewers:0});
    profile.stream=null;
    await page.reload();
    await panel.getByText("Inactive").waitFor();
    await checkHeaders("Paused","amber");
    await check("paused",[1440,390,320]);
    worker.online=false;
    profile.stale=true;
    Object.assign(sub,{status:"worker_offline",desired_state:"running",runtime_at:"2026-03-01T10:00:00Z"});
    await page.reload();
    await panel.getByText("Cached").waitFor();
    await panel.getByText("Worker offline").waitFor();
    await checkHeaders("Worker offline","red");
    await check("offline",[1440,320]);
    worker.online=true;
    profile.stale=false;
    Object.assign(sub,{status:"running",session_started_at:new Date(Date.now()-120000).toISOString(),
      active_viewers:100,runtime_at:new Date().toISOString()});
    await page.reload();
    await panel.getByText("100%").waitFor();
    await checkHeaders("Connected","green");
    await check("connected",[1440,320]);
    assert.deepEqual(errors,[]);
    console.log("Session health checks passed");
  } finally { await browser.close(); }
})().catch(error=>{console.error(error);process.exitCode=1;});
