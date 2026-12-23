const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const assert = require("node:assert/strict");
const fs = require("node:fs");
(async () => {
  fs.mkdirSync("artifacts", { recursive: true });
  const browser = await chromium.launch({
    headless: true,
    executablePath: process.env.CHROMIUM_PATH || undefined,
    args: ["--no-sandbox"],
  });
  const page = await browser.newPage({
    viewport: { width: 1440, height: 1100 },
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const base = process.env.TEST_URL || "http://127.0.0.1:3100";
  try {
    await page.goto(base);
    await page.getByText("Feed your monster.").waitFor();
    await page.screenshot({
      path: "artifacts/landing-desktop.png",
      fullPage: true,
    });
    assert.equal(await page.locator("#m2").isDisabled(), true);
    assert.equal(await page.locator("#m3").isDisabled(), true);
    await page.goto(base + "/register");
    const email = `ui-smoke-${Date.now()}@example.test`;
    await page.getByLabel("Your name").fill("Alex");
    await page.getByLabel("Email address").fill(email);
    await page
      .getByLabel("Password", { exact: true })
      .fill("Ui-test-password-2026!");
    await page.getByRole("button", { name: "Create account" }).click();
    await page.waitForURL("**/dashboard");
    await page.getByRole("heading", { name: /Welcome back/ }).waitFor();
    await page.getByRole("link",{name:"Set up channel"}).click();
    await page.getByLabel("Kick channel name").fill("test_channel");
    await page.getByRole("button", { name: "Activate free trial" }).click();
    await page.getByRole("button", { name: "Start engine" }).waitFor();
    await page.screenshot({
      path: "artifacts/dashboard-desktop.png",
      fullPage: true,
    });
    await page.getByLabel("Target connections").fill("10");
    await page.getByRole("button", { name: "Save settings" }).click();
    await page.getByText("Settings saved.", { exact: false }).waitFor();
    await page.goto(base + "/dashboard/billing");
    await page.getByRole("button", { name: "Choose Mega Kaiju" }).click();
    await page.getByText("USD $24",{exact:true}).waitFor();
    await page.getByText("7 days",{exact:true}).click();
    await page.getByText("USD $8",{exact:true}).waitFor();
    await page.goto(base + "/dashboard/support");
    await page.getByLabel("Subject").fill("Browser test");
    await page
      .getByLabel("Message", { exact: true })
      .fill("The browser integration test created this support request.");
    await page.getByRole("button", { name: "Send request" }).click();
    await page.locator(".support-row").getByText("Browser test").waitFor();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(base + "/dashboard");
    await page.getByRole("heading", { name: /Welcome back/ }).waitFor();
    await page.screenshot({
      path: "artifacts/dashboard-mobile.png",
      fullPage: true,
    });
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth,
      ),
      false,
    );
    await page.getByRole("button", { name: "Open navigation" }).click();
    await page.getByRole("link", { name: "Settings", exact: true }).click();
    await page.getByRole("heading", { name: "Your workspace." }).waitFor();
    await page.goto(base);
    await page.screenshot({
      path: "artifacts/landing-mobile.png",
      fullPage: true,
    });
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth,
      ),
      false,
    );
    assert.deepEqual(errors, []);
    fs.writeFileSync(
      "artifacts/ui-test-account.json",
      JSON.stringify({ email }),
    );
    console.log(
      "PASS: desktop/mobile landing, registration, trial, viewer configuration, billing, support, navigation; no browser exceptions or horizontal overflow.",
    );
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
