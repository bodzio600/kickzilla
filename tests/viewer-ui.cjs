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
    await page.getByLabel("Kick channel name").fill("magnumlogan");
    await page.getByRole("button",{name:"Activate free trial"}).click();
    await page.getByText("Activity will appear",{exact:false}).waitFor();
    await page.getByLabel("Target connections").fill("10");
    await page.getByLabel("Start delay").selectOption("180");
    await page.getByLabel("Connection ramp").selectOption("1200");
    await page.getByRole("button",{name:"Save settings"}).click();
    await page.getByText("Settings saved.",{exact:false}).waitFor();
    const end=Date.now();
    const samples=Array.from({length:720},(_,i)=>({
      created_at:new Date(end-(719-i)*15000).toISOString(),
      active_viewers:24+Math.round(2*Math.sin(i/23)+Math.sin(i/5)),
      observed_viewers:i<10?100:i>300&&i<318?null:Math.round(51+12*Math.sin(i/56)+6*Math.cos(i/17)+2*Math.cos(i/3)),
    }));
    await page.route("**/samples",route=>route.fulfill({json:samples}));
    await page.reload();
    const plot=page.locator(".trace");
    await plot.waitFor();
    for(const [label,value] of [["Target connections","10"],["Start delay","180"],["Connection ramp","1200"]])
      assert.equal(await page.getByLabel(label).inputValue(),value);
    for(const width of [1440,1100,390,320]){
      await page.setViewportSize({width,height:900});
      await page.locator(".stats-grid").evaluate(el=>window.scrollBy(0,el.getBoundingClientRect().top-86));
      await page.waitForTimeout(500);
      await page.screenshot({path:"/tmp/overview"+width+".png"});
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      for(const [name,count] of [["15m",60],["1h",240],["All",719]]){
        await page.locator(".timeline").getByRole("button",{name,exact:true}).click();
        assert.equal(await plot.getAttribute("aria-valuemax"),String(count));
      }
      await plot.hover();
      await page.locator(".readout").waitFor();
      await plot.press("ArrowRight");
      await plot.press("Escape");
      assert.equal(await page.locator(".readout").count(),0);
    }
    assert.deepEqual(errors,[]);
    console.log("PASS");
  } finally {await browser.close()}
})();
