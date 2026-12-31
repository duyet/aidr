#!/usr/bin/env node
// Capture the live pages this film shows, read-only, into capture/ (gitignored): the phone view of
// aidr.today at 402x874, 3x, which is 1206x2622, the shot size build.mjs lays out (as the iPhone
// captures of v0.1.23). Both shots are AI;DR's own drawings: the Paper of the day chart and the
// Models list. Pages change every day, so the dates below pin what the film shows.
//
//   PUPPETEER_CORE=<path to puppeteer-core> CHROME=<chrome binary> node v0.1.32/capture.mjs
import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dirname);
const OUT = join(ROOT, "capture");
const SHOTS = { paper: "/papers/2026-12-31", models: "/models" };
const { default: puppeteer } = await import(
  process.env.PUPPETEER_CORE ?? "puppeteer-core"
);

mkdirSync(OUT, { recursive: true });
const browser = await puppeteer.launch({
  executablePath: process.env.CHROME,
  args: ["--hide-scrollbars", "--no-sandbox"],
});
try {
  for (const lang of ["en", "vi"])
    for (const [name, path] of Object.entries(SHOTS)) {
      const page = await browser.newPage();
      await page.setViewport({
        width: 402,
        height: 874,
        deviceScaleFactor: 3,
        isMobile: true,
        hasTouch: true,
      });
      // The site keeps connections open, so wait for the DOM and a fixed settle, not network idle.
      await page.goto(`https://aidr.today${path}?lang=${lang}`, {
        waitUntil: "domcontentloaded",
        timeout: 60000,
      });
      await new Promise((r) => setTimeout(r, 5000));
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: join(OUT, `${name}-${lang}.png`) });
      console.log(`captured ${name}-${lang}`);
      await page.close();
    }
} finally {
  await browser.close();
}
