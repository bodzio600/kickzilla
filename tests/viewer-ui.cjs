const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const base = process.env.TEST_URL || "http://127.0.0.1:3100";
(async () => {
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:["--no-sandbox"]});
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(9000);
    const errors = [];
    page.on("pageerror", e=>errors.push(e.message));
    page.on("console", m=>{if(m.text().includes("Expected number")) errors.push(m.text())});
    await page.goto(base+"/register");
    await page.getByLabel("Your name").fill("Alex");
    const email = "chart-"+randomUUID()+"@example.test";
    console.log(email);
    await page.getByLabel("Email address").fill(email);
    await page.getByLabel("Password",{exact:true}).fill(randomUUID()+"Aa1!");
    await page.getByRole("button",{name:"Create account"}).click();
    await page.getByRole("link",{name:"Set up channel"}).click();
    await page.getByLabel("Kick channel name").fill("magnumlogan");
    await page.getByRole("button",{name:"Activate free trial"}).click();
    await page.getByRole("button",{name:"Start engine"}).waitFor();
    assert.equal(await page.getByLabel("Start delay").inputValue(),"300");
    await page.getByLabel("Start delay").selectOption("0");
    assert.equal(await page.getByLabel("Connection ramp").inputValue(),"3600");
    await page.getByRole("button",{name:"Save settings"}).click();
    await page.getByText("Settings saved.",{exact:false}).waitFor();
    await page.locator(".versions summary").click();
    await page.getByRole("button",{name:"Restore"}).first().click();
    assert.equal(await page.getByLabel("Start delay").inputValue(),"300");
    await page.getByRole("button",{name:"Discard"}).click();
    assert.equal(await page.getByLabel("Connection ramp").inputValue(),"3600");
    await page.locator(".versions summary").click();
    await page.getByLabel("Target connections").fill("10");
    await page.getByLabel("Start delay").selectOption("180");
    await page.getByLabel("Connection ramp").selectOption("1200");
    await page.getByRole("button",{name:"Save settings"}).click();
    await page.getByText("Settings saved.",{exact:false}).waitFor();
    const end=Date.now();
    const samples=Array.from({length:17280},(_,i)=>({
      created_at:new Date(end-(17279-i)*15000).toISOString(),
      active_viewers:24+Math.round(2*Math.sin(i/23)+Math.sin(i/5)),
      observed_viewers:i<10?100:i>300&&i<318?null:Math.round(51+12*Math.sin(i/56)+6*Math.cos(i/17)+2*Math.cos(i/3)),
    }));
    await page.route("**/samples*",route=>{
      const since=new URL(route.request().url()).searchParams.get("since");
      return route.fulfill({json:since?samples.filter(s=>s.created_at>=since):samples});
    });
    await page.reload();
    await page.getByRole("button",{name:"Start engine"}).waitFor();
    for(const [label,value] of [["Target connections","10"],["Start delay","180"],["Connection ramp","1200"]])
      assert.equal(await page.getByLabel(label).inputValue(),value);
    await page.getByRole("switch").click();
    await page.getByRole("button",{name:/Preview stream/}).click();
    assert.match(await page.locator(".player iframe").getAttribute("src"),/^https:\/\/player.kick.com\/magnumlogan/);
    await page.getByRole("button",{name:/Preview stream/}).click();
    for(const width of [1440,390,320]){
      await page.setViewportSize({width,height:900});
      await page.waitForTimeout(400);
      await page.locator(".engine-layout").screenshot({path:"/tmp/engine"+width+".png"});
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    }
    await page.locator(".page-heading").getByRole("link",{name:"Overview"}).click();
    const plot=page.locator(".trace");
    await plot.waitFor();
    assert.equal(await page.getByRole("button",{name:/Change channel/}).count(),0);
    await page.locator(".stats-grid").getByText("Kick viewers").waitFor();
    assert.equal(await page.locator("#viewer-controls").count(),0);
    for(const width of [1440,1100,390,320]){
      await page.setViewportSize({width,height:900});
      await page.locator(".stats-grid").evaluate(el=>window.scrollBy(0,el.getBoundingClientRect().top-86));
      await page.waitForTimeout(500);
      await page.screenshot({path:"/tmp/overview"+width+".png"});
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      for(const [name,count] of [["15m",60],["1h",240],["6h",1440],["12h",2880],["24h",5760],["48h",11520],["72h",17279]]){
        await page.locator(".timeline").getByRole("button",{name,exact:true}).click();
        assert.equal(await plot.getAttribute("aria-valuemax"),String(count));
      }
      await page.getByLabel("Activity day").selectOption({index:2});
      assert.equal(await plot.getAttribute("aria-valuemax"),"5759");
      await page.getByLabel("Activity metric").selectOption("observed_viewers");
      assert.equal(await page.locator(".series-key strong").innerText(),"Kick viewers");
      await page.getByLabel("Activity metric").selectOption("both");
      await plot.hover();
      await page.locator(".readout").waitFor();
      await plot.press("ArrowRight");
      await plot.press("Escape");
      assert.equal(await page.locator(".readout").count(),0);
    }
    await page.locator(".page-heading").getByRole("link",{name:"Viewer engine"}).click();
    await page.getByRole("switch").waitFor();
    assert.equal(await page.getByRole("switch").getAttribute("aria-checked"),"true");
    const subscription = (await (await page.request.get(base+"/api/dashboard")).json()).subscriptions[0];
    for(const data of [{startDelaySeconds:301},{rampSeconds:3601}]){
      const res = await page.request.patch(base+"/api/subscriptions/"+subscription.id,{data});
      assert.equal(res.status(),400);
    }
    await page.locator(".versions summary").click();
    await page.getByRole("button",{name:"Restore"}).first().click();
    await page.getByRole("button",{name:"Save settings"}).click();
    await page.getByText("Settings saved.",{exact:false}).waitFor();
    assert.equal(await page.getByLabel("Connection ramp").inputValue(),"3600");
    // Simulate stream state changes without starting any viewer sessions.
    let live=false;
    await page.route("**/api/kick/**",r=>r.fulfill({json:{
      slug:"magnumlogan",name:"magnumlogan",recent:[],chat:[],features:[],updated:Date.now(),
      stream:live?{title:"Test",viewers:10}:null
    }}));
    await page.route("**/api/dashboard",async route=>{
      const response=await route.fetch();
      const json=await response.json();
      Object.assign(json.subscriptions[0],{desired_state:"running",session_started_at:new Date(Date.now()-90000).toISOString()});
      await route.fulfill({response,json});
    });
    await page.addInitScript(()=>{
      const interval=window.setInterval.bind(window);
      window.setInterval=(cb,ms,...args)=>interval(cb,ms===61000?500:ms,...args);
    });
    await page.reload();
    await page.locator(".air").filter({hasText:"Offline"}).waitFor();
    assert.match(await page.locator(".session-time strong").innerText(),/00:01:3/);
    live=true;
    await page.locator(".stream-notice").filter({hasText:"is live now"}).waitFor();
    live=false;
    await page.locator(".stream-notice").filter({hasText:"ended the stream"}).waitFor();
    assert.deepEqual(errors,[]);
    console.log("PASS");
  } finally {await browser.close()}
})();
