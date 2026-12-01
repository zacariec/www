import assert from "node:assert/strict";
import process from "node:process";
import { setTimeout as delay } from "node:timers/promises";

// eslint-disable-next-line import-x/no-extraneous-dependencies -- Chromium is a QA-only dependency.
import puppeteer from "puppeteer-core";

const fixture = process.env.REFERENCE_FIXTURE_URL || "http://127.0.0.1:4496/reference-review";

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME_PATH,
  headless: true,
  args: ["--no-sandbox", "--disable-dev-shm-usage"],
});
async function checkViewport(width) {
  const page = await browser.newPage();
  await page.setViewport({
    width,
    height: width === 390 ? 844 : 900,
    isMobile: width === 390,
    hasTouch: width === 390,
  });
  await page.goto(fixture, { waitUntil: "networkidle2" });
  await page.waitForSelector(".refs-ready");
  assert.equal(await page.$$eval(".ref-trigger", (els) => els.length), 12);
  assert.equal(await page.$$eval("#ref-1 .ref-quote", (els) => els.length), 2);
  await page.$eval("#p1", (el) => el.scrollIntoView({ block: "start", behavior: "instant" }));
  await page.click(".ref-trigger");
  await page.mouse.move(2, 2);
  await delay(350);
  const rect = await page.$eval(".reference[data-open]", (el) => {
    const box = el.querySelector(".source-box").getBoundingClientRect();
    const col = el.closest("p").getBoundingClientRect();
    return [
      box.x,
      box.right,
      col.x,
      col.right,
      box.bottom,
      document.querySelector(".bottom-tabs").getBoundingClientRect().top,
    ];
  });
  if (width === 390) assert.ok(rect[4] <= rect[5] + 2, JSON.stringify(rect));
  else assert.ok(rect[0] >= rect[2] - 1 && rect[1] <= rect[3] + 1, JSON.stringify(rect));
  await page.screenshot({
    path: `guidelines/reference-qa/${width}.webp`,
    type: "webp",
    quality: 80,
  });
  await page.keyboard.press("Escape");
  assert.equal(await page.$(".reference[data-open]"), null);
  assert.equal(await page.evaluate(() => document.activeElement.className), "ref-trigger");
  await page.keyboard.press("Space");
  await page.keyboard.press("Tab");
  assert.equal(await page.evaluate(() => document.activeElement.tagName), "BUTTON");
  await page.keyboard.press("Tab");
  assert.equal(await page.evaluate(() => document.activeElement.className), "source-link");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await page.waitForSelector("#ref-1[data-lit]");
  await page.$eval("#p2 .ref-trigger", (e) => e.click());
  await page.$eval("#p3 .ref-trigger", (e) => e.click());
  assert.equal(await page.$$eval(".reference[data-open]", (els) => els.length), 1);
  await page.$eval("#p3 .ref-trigger", (e) => e.click());
  assert.equal(await page.$(".reference[data-open]"), null);
  await page.$eval("#p1 .ref-trigger", (e) => e.click());
  await page.$eval("#p1 .source-bar button", (e) => e.click());
  assert.equal(await page.$(".reference[data-open]"), null);
  await page.$eval("#p1 .ref-trigger", (e) => e.click());
  await page.$eval(".article-hero", (e) => e.click());
  assert.equal(await page.$(".reference[data-open]"), null);
  await page.goto(`${fixture}?baseline`);
  assert.equal(await page.$("#references"), null);
  await page.setJavaScriptEnabled(false);
  await page.goto(fixture);
  await page.focus(".ref-trigger");
  assert.equal(await page.$eval(".source-box", (el) => getComputedStyle(el).display), "block");
  await page.close();
  console.log(`${width} passed`);
}
try {
  await checkViewport(390);
  await checkViewport(924);
  await checkViewport(1280);
  await checkViewport(1920);
} finally {
  await browser.close();
}
