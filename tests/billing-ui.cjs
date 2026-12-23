const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const base = process.env.TEST_URL || "http://127.0.0.1:3100";
(async () => {
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:["--no-sandbox"]});
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(7500);
    const get = path => page.request.get(base+"/api/"+path);
    assert.equal((await (await get("plans")).json()).availability.paymentMode,"dry_run");
    const click = name => page.getByRole("button",{name,exact:true}).click();
    await page.goto(base+"/register");
    await page.getByLabel("Your name").fill("Alex");
    await page.getByLabel("Email address").fill("cart-"+randomUUID()+"@example.test");
    await page.getByLabel("Password",{exact:true}).fill(randomUUID()+"Aa1!");
    await click("Create account");
    await page.waitForURL("**/dashboard");
    assert.equal((await get("billing/admin/orders")).status(),403);
    const cart = base+"/dashboard/billing?plan=mega";
    for (const [action,title] of [
      ["Simulate success","Test payment confirmed"],
      ["Simulate decline","Payment declined"],
      ["Cancel order","Order cancelled"]
    ]) {
      await page.goto(cart);
      await page.locator(".pay-cart").waitFor();
      assert.equal(await page.locator(".test-card").count(),0);
      await page.getByText("7 days",{exact:true}).click();
      await page.getByPlaceholder("Username or kick.com link").fill("xqc");
      await click("Review test order");
      await click(action);
      await page.getByRole("heading",{name:title}).waitFor();
      await click("Back to billing");
    }
    assert.equal((await (await get("dashboard")).json()).subscriptions.length,0);
    for(const mode of ["stripe_live","disabled","stripe_test"]) {
      await page.route("**/api/billing",async route=>{
        const json=await (await route.fetch()).json();
        await route.fulfill({json:{...json,mode,enabled:mode!=="disabled",live:mode==="stripe_live",environment:mode==="stripe_live"?"production":"development"}});
      });
      await page.goto(cart);
      await page.locator(".pay-cart").waitFor();
      assert.equal(await page.locator(".test-card").count(),Number(mode==="stripe_test"));
      await page.unroute("**/api/billing");
    }
    console.log("Billing UI checks passed");
  } finally {await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
