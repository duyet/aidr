#!/usr/bin/env node
// Capture the story this film shows, from the live site, into capture/ (gitignored): the first story of
// the home card on a phone 402 wide, 3x, cropped to the story, once closed (`card`) and once open
// (`open`), in English and Vietnamese. Heights and the text on screen go to data/card.json, because
// the brief changes every 30 minutes. Read-only: everything but GET is blocked, so a capture adds no
// view and no analytics event.
//
//   PUPPETEER_CORE=<path to puppeteer-core> CHROME=<chrome binary> node v0.1.36/capture.mjs
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dirname);
const OUT = join(ROOT, "capture");
const { default: puppeteer } = await import(
  process.env.PUPPETEER_CORE ?? "puppeteer-core"
);

mkdirSync(OUT, { recursive: true });
mkdirSync(join(ROOT, "data"), { recursive: true });
const browser = await puppeteer.launch({
  executablePath: process.env.CHROME,
  args: ["--hide-scrollbars", "--no-sandbox"],
});
const data = { url: "https://aidr.today/", captured: new Date().toISOString() };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
try {
  for (const lang of ["en", "vi"]) {
    const context = await browser.createBrowserContext();
    const page = await context.newPage();
    await page.setViewport({
      width: 402,
      height: 1300, // tall enough for the open story, clear of the page's bottom bar
      deviceScaleFactor: 3,
      isMobile: true,
      hasTouch: true,
    });
    await page.emulateTimezone("Asia/Ho_Chi_Minh");
    await page.setRequestInterception(true);
    page.on("request", (r) =>
      r.method() === "GET" ? r.continue() : r.abort()
    );
    // The topic prompt is already answered, as it is for a returning reader.
    await page.evaluateOnNewDocument(() =>
      localStorage.setItem(
        "news_prefs",
        JSON.stringify({ topicsPromptDismissed: true })
      )
    );
    // The site keeps connections open, so wait for the DOM and a fixed settle, not network idle.
    await page.goto(`https://aidr.today/?lang=${lang}`, {
      waitUntil: "domcontentloaded",
      timeout: 60000,
    });
    await wait(5000);
    await page.evaluate(() => document.fonts.ready);
    const STORY = 'ol > li[class*="group/story"]';
    const PAD = 10;
    const shoot = async (name) => {
      const box = await page.evaluate((sel) => {
        const li = document.querySelector(sel);
        const r = li.getBoundingClientRect();
        const f = li.querySelector("dl").getBoundingClientRect();
        return {
          top: r.top,
          height: r.height,
          facts: [f.top - r.top, f.bottom - r.top],
          text: li.innerText,
        };
      }, STORY);
      const height = Math.round(box.height + 2 * PAD);
      await page.screenshot({
        path: join(OUT, `${name}-${lang}.png`),
        clip: { x: 0, y: box.top - PAD, width: 402, height },
      });
      return { height, facts: box.facts.map((y) => y + PAD), text: box.text };
    };
    const closed = await shoot("card");
    await page.evaluate(
      (sel) => document.querySelector(`${sel} h3 a`).click(),
      STORY
    );
    await wait(1000);
    const open = await shoot("open");
    data[lang] = { closed, open };
    console.log(lang, closed.height, closed.facts, open.height);
    await context.close();
  }
} finally {
  await browser.close();
}
writeFileSync(
  join(ROOT, "data/card.json"),
  `${JSON.stringify(data, null, 2)}\n`
);
