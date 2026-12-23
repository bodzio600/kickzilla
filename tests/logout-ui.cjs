const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const assert = require("node:assert/strict");
const base = process.env.TEST_URL || "http://127.0.0.1:3100";
const output = process.env.SCREENSHOT_DIR;
const user = {id:"test",display_name:"Local Admin",is_admin:true};
(async()=>{
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:["--no-sandbox"]});
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(5000);
    let logouts = 0;
    await page.route("**/api/**",route=>{
      const path = new URL(route.request().url()).pathname;
      if (path==="/api/auth/logout") logouts++;
      const routes = {
        "/api/auth/me":user,
        "/api/plans":{plans:[]},
        "/api/dashboard":{user,support:{unread:0,waiting:2},subscriptions:[],events:[],worker:{online:true}}
      };
      return route.fulfill({json:routes[path]||[]});
    });
    const dialog = page.getByRole("dialog",{name:"Log out?"});
    for (const [width,height] of [[1440,1000],[1024,760],[390,844],[320,640]]) {
      await page.setViewportSize({width,height});
      await page.goto(base+"/dashboard/settings");
      if (width<=850) await page.getByRole("button",{name:"More"}).click();
      const open = page.locator(".user-card").getByRole("button",{name:"Log out"});
      await open.scrollIntoViewIfNeeded();
      await page.waitForTimeout(300);
      const edges = await page.locator(".sidebar-bottom > *").evaluateAll(els=>els.map(el=>{
        const r=el.getBoundingClientRect(); return [Math.round(r.left),Math.round(r.right)];
      }));
      assert.deepEqual(edges[0],edges[1]);
      if(output) await page.screenshot({path:`${output}/sidebar-${width}.png`});
      await open.click();
      await dialog.waitFor();
      if(output) await page.screenshot({path:`${output}/dialog-${width}.png`});
      await dialog.getByRole("button",{name:"Cancel"}).click();
      await dialog.waitFor({state:"hidden"});
      await open.click();
      await page.keyboard.press("Escape");
      await dialog.waitFor({state:"hidden"});
      await open.click();
      await page.mouse.click(5,5);
      await dialog.waitFor({state:"hidden"});
    }
    assert.equal(logouts,0);
    await page.locator(".user-card").getByRole("button",{name:"Log out"}).click();
    await dialog.getByRole("button",{name:"Log out"}).click();
    await page.waitForURL(url=>!url.pathname.startsWith("/dashboard"));
    assert.equal(logouts,1);
    console.log("Logout checks passed");
  } finally { await browser.close(); }
})().catch(error=>{console.error(error);process.exit(1)});
