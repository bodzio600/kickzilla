const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const assert = require("node:assert/strict");
const base = process.env.TEST_URL || "http://127.0.0.1:3100";
const user = {id:"test",display_name:"Test"};
const info = {
  slug:"demo",name:"Demo",followers:55,verified:true,updated:Date.now(),
  settings:{"Followers only":true},followingMinutes:60,features:[],recent:[],chat:[],
  stream:{title:"Live stream",tags:["English"],viewers:1200}
};
const videos = [
  {title:"Recent",startedAt:"2026-01-03T08:00:00Z",duration:7200,viewers:45,category:"Music"},
  {title:"Older",startedAt:"2026-01-01T10:00:00Z",duration:3600,viewers:55,category:"Art"},
  {title:"Current",startedAt:"2026-01-04T00:00:00Z",live:true,duration:20,viewers:1200}
];
(async()=>{
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:["--no-sandbox"]});
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(5000);
    const errors = [];
    page.on("pageerror",error=>errors.push(error.message));
    await page.route("**/api/**",route=>{
      const path = new URL(route.request().url()).pathname;
      const routes = {
        "/api/auth/me":user,
        "/api/plans":{plans:[]},
        "/api/dashboard":{user,subscriptions:[],events:[],worker:{online:true}},
        "/api/channel-checker/demo":{info,videos,clips:null},
        "/api/kick/demo":info
      };
      return route.fulfill({status:routes[path]?200:404,json:routes[path]||{}});
    });
    await page.goto(base+"/dashboard");
    await page.locator(".sidebar").getByText("Channel Checker").click();
    const search = page.getByLabel("Kick username or link");
    await search.fill("https://kick.com/Demo/");
    await search.press("Enter");
    await page.locator(".cc-profile").waitFor();
    assert.equal(new URL(page.url()).searchParams.get("channel"),"demo");
    assert.deepEqual(await page.locator(".cc-metrics strong").allTextContents(),["55","50","2","3"]);
    assert.equal(await page.locator(".cs-week button").count(),168);
    await page.locator(".cs-week button").first().press("ArrowRight");
    assert.match(await page.locator(".cs-detail").last().innerText(),/01:00/);
    for(const width of [1440,390,320]){
      await page.setViewportSize({width,height:800});
      for(const tab of ["Overview","Top clips","Broadcasts"]){
        await page.locator(".cc-tabs").getByText(tab).click();
        assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);
        if(tab==="Top clips") assert.match(await page.locator(".cm-empty").innerText(),/couldn’t load/);
      }
      await page.getByLabel("Filter by category").selectOption("Art");
      assert.equal(await page.locator(".cm-broadcast h3").innerText(),"Older");
      await page.getByLabel("Search by title").fill("recent");
      await page.getByText("No matching broadcasts.").waitFor();
      await page.getByText("Clear filters").click();
      await page.getByLabel("Sort by").selectOption("duration");
      assert.equal(await page.locator(".cm-broadcast h3").first().innerText(),"Recent");
    }
    await search.fill("@missing");
    await search.press("Enter");
    await page.getByText(/Channel not found/).waitFor();
    await page.locator(".kick-search input").fill("demo");
    await page.locator(".result-actions a").click();
    await page.locator(".kick-result").waitFor({state:"hidden"});
    await page.locator(".cc-profile").waitFor();
    assert.deepEqual(errors,[]);
    console.log("Channel Checker UI passed");
  } finally { await browser.close(); }
})().catch(error=>{console.error(error);process.exitCode=1;});
