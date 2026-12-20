import { chromium } from "playwright";
import assert from "node:assert/strict";
import { once } from "node:events";
import { serve } from "./serve.mjs";
import { presets } from "../examples/scenarios.mjs";
const server = serve(0);
await once(server, "listening");
const url = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ channel: process.env.CI ? "chromium" : "chrome" });
try {
  for (const [name, width, height] of [
    ["desktop", 1440, 1000],
    ["mobile", 390, 844],
  ]) {
    const page = await browser.newPage({
      viewport: { width, height },
      permissions: ["clipboard-read", "clipboard-write"],
    });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("request", (req) => {
      if (!req.url().startsWith(`${url}/`)) errors.push("unexpected network");
    });
    await page.goto(url);
    const text = (id) => page.locator(`#${id}`).textContent();
    assert.equal(await text("percent"), "77.8%");
    assert.equal(await page.locator("#cartons button").count(), 18);
    assert.match(await text("badge"), /Partial delivery.*1 exception/);
    await page.focus("#all");
    await page.keyboard.press("Tab");
    assert.equal(await page.evaluate(() => document.activeElement.id), "timeline");
    await page.evaluate(() => document.activeElement.blur());
    if (process.argv.includes("--capture"))
      await page.screenshot({ path: `docs/${name}.png`, fullPage: true });
    for (const scenario of presets) {
      await page.selectOption("#preset", scenario);
      assert.equal(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        true,
        scenario,
      );
      if (scenario === "Customs hold")
        assert.match(await text("badge"), /Partial delivery.*3 exceptions/);
      if (scenario === "Master AWB") assert.match(await text("extra"), /1 missing/);
      if (scenario === "Webhook replay") assert.match(await text("extra"), /0 new changes/);
      if (scenario === "Returned package") assert.match(await text("extra"), /1 returned/);
      if (scenario === "All delivered") assert.equal(await text("percent"), "100%");
      if (scenario === "Carrier handoff") {
        await page.locator("#cartons button").first().click();
        assert.match(await text("detail"), /Forwarder.*DPD/);
      }
      if (scenario === "Revised ETA") assert.match(await text("extra"), /2 days/);
      if (scenario === "Missing cartons") assert.match(await text("extra"), /3 missing/);
    }
    await page.selectOption("#preset", presets[0]);
    await page.selectOption("#filter", "Delayed");
    assert.equal(await page.locator("#cartons button").count(), 1);
    await page.click("#reset");
    await page.click("#copy");
    assert.equal(
      JSON.parse(await page.evaluate(() => navigator.clipboard.readText())).expectedIds.length,
      18,
    );
    await page.click("#install");
    assert.match(await page.evaluate(() => navigator.clipboard.readText()), /tgz/);
    await page.click("#edit");
    await page.fill("#raw", "{");
    await page.click("#apply");
    assert.match(await text("error"), /Invalid JSON/);
    await page.fill("#raw", JSON.stringify({ shipmentId: "<b>test</b>", events: [] }));
    await page.click("#apply");
    assert.equal(await page.locator("#ref b").count(), 0);
    await page.click("#json summary");
    await page.waitForFunction(() => document.querySelector("#output").textContent.length > 0);
    assert.deepEqual(JSON.parse(await text("output")).timeline, []);
    await page.click('a[href="./guide.html"]');
    assert.match(await page.title(), /Guide/);
    assert.deepEqual(errors, []);
    console.log(name, presets.length, "presets passed");
    await page.close();
  }
} finally {
  await browser.close();
  server.close();
}
