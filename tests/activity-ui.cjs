const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const base = process.env.TEST_URL || "http://127.0.0.1:3100";
const output = process.env.SCREENSHOT_DIR;
const user = {id:"test",display_name:"Alex"};
const events = [
  ["Viewer configuration updated.", 0, "18:42"],
  ["Stream is live. Starting viewer connections.", 0, "18:36"],
  ["Viewer engine start requested.", 0, "18:34"],
  ["WebSocket connection timed out.", 0, "17:51", "error"],
  ["Viewer connections stopped.", 1, "22:01"],
  ["Viewer engine pause requested.", 1, "22:00"],
  ["Channel not found (HTTP 404).", 1, "21:45","error"],
  ["Free viewer trial activated. Press Start to connect.", 2, "10:12"],
].map(([message,days,time,level="info"],id)=>{
  const date = new Date();
  date.setDate(date.getDate()-days);
  date.setHours(...time.split(":").map(Number),id+10,0);
  return {id:String(id),message,level,channel:id>3?"nightowl":"xqc",created_at:date.toISOString()};
});
(async()=>{
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:["--no-sandbox"]});
  try {
    const page = await browser.newPage({viewport:{width:1440,height:960}});
    page.setDefaultTimeout(5000);
    const errors = [];
    page.on("pageerror",error=>errors.push(error.message));
    await page.route("**/api/**",route=>{
      const path = new URL(route.request().url()).pathname;
      const routes = {
        "/api/auth/me":user,
        "/api/plans":{plans:[]},
        "/api/dashboard":{user,subscriptions:[],events,worker:{online:true}}
      };
      return route.fulfill({status:routes[path]?200:404,json:routes[path]||{}});
    });
    const shot = async name=>{
      if(!output)return;
      fs.mkdirSync(output,{recursive:true});
      await page.screenshot({path:output+"/"+name+".png"});
    };
    await page.goto(base+"/dashboard/activity");
    await page.locator(".event-row").first().waitFor();
    await shot("desktop");
    for(const width of [1024,768,390,320]){
      await page.setViewportSize({width,height:844});
      await page.waitForTimeout(250);
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);
      await shot("mobile-"+width);
    }
    const rows = page.locator(".event-row");
    await page.getByRole("button",{name:/^Errors/}).click();
    assert.equal(await rows.count(),2);
    await page.getByLabel("Search activity").fill("@xqc");
    assert.equal(await rows.count(),1);
    await page.locator(".event-row summary").click();
    await page.waitForResponse(r=>r.url().endsWith("/api/dashboard"));
    await page.getByText("WebSocket connection timed out.").waitFor();
    await shot("error");
    const download = page.waitForEvent("download");
    await page.getByRole("button",{name:"Export"}).click();
    const file = await (await download).path();
    assert.deepEqual(JSON.parse(fs.readFileSync(file,"utf8")),[events[3]]);
    await page.getByLabel("Search activity").fill("no matches here");
    await page.getByText("No matching events").waitFor();
    await page.getByText("Show all events").click();
    assert.equal(await rows.count(),events.length);
    await page.goto(base+"/dashboard");
    await page.locator(".activity-log.compact").waitFor();
    assert.equal(await rows.count(),5);
    await page.locator(".activity-log").scrollIntoViewIfNeeded();
    await shot("compact");
    events.length=0;
    await page.getByText("View all",{exact:true}).click();
    await page.getByText("No activity yet").waitFor();
    await shot("empty");
    assert.deepEqual(errors,[]);
    console.log("Activity log UI passed");
  } finally { await browser.close(); }
})().catch(error=>{console.error(error);process.exitCode=1;});
