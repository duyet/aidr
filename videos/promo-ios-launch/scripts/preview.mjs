#!/usr/bin/env node
// Put the later cuts on a private preview page: copy each render and cover into renders/preview/ under a name that
// carries a hash of its bytes (og.aidr.today caches files, so a changed file needs a new name), write index.html with
// a player, download links and the post copy from posts.md, and upload the folder to the aidr-og bucket.
//   node scripts/preview.mjs                      # build renders/preview/ only
//   CLOUDFLARE_API_TOKEN=... CLOUDFLARE_ACCOUNT_ID=... node scripts/preview.mjs preview/<unguessable-folder> <path to apps/web>
// The folder name is the only protection: make it long and random, and keep it out of git. Nothing here posts anywhere.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dirname, "..");
const [prefix, webDir] = process.argv.slice(2);
const out = join(ROOT, "renders/preview");
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
const CUTS = [
  ["tour", "Tour: the app's features, one after another"],
  ["news", "News: the day's headlines through the app"],
  ["hook", "Hook: the short cut for TikTok, Reels and Shorts"],
];
const SHAPES = [
  ["en", "16x9", "English 16:9 (YouTube, X)"],
  ["en", "9x16", "English 9:16 (TikTok, Reels, Shorts)"],
  ["vi", "16x9", "Tiếng Việt 16:9"],
  ["vi", "9x16", "Tiếng Việt 9:16"],
];
const files = [];
const stage = (src, stem, ext) => {
  const name = `${stem}-${createHash("sha256").update(readFileSync(src)).digest("hex").slice(0, 8)}${ext}`;
  copyFileSync(src, join(out, name));
  files.push(name);
  return name;
};
const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
const seconds = (f) =>
  Number(
    execFileSync("ffprobe", [
      "-v",
      "error",
      "-show_entries",
      "format=duration",
      "-of",
      "csv=p=0",
      f,
    ]).toString()
  ).toFixed(1);
// The post copy for one cut: its "## " section of posts.md, between "# Later cuts" and "# After approval".
const posts = readFileSync(join(ROOT, "posts.md"), "utf8");
const later = posts.slice(
  posts.indexOf("# Later cuts"),
  posts.indexOf("# After approval")
);
const after = posts.slice(posts.indexOf("# After approval"));
const section = (text, title) => {
  const at = text.search(new RegExp(`^## ${title}`, "mi"));
  if (at < 0) throw new Error(`posts.md has no section for ${title}`);
  const rest = text.slice(at);
  const end = rest.slice(3).search(/^(## |---|# )/m);
  return (end < 0 ? rest : rest.slice(0, end + 3)).trim();
};

let body = "";
for (const [cut, title] of CUTS) {
  body += `<h2>${esc(title)}</h2>\n`;
  for (const [lang, shape, label] of SHAPES) {
    const name = `${cut}-${lang}-${shape}`;
    const dir = join(ROOT, "cuts", name, "renders");
    const mp4 = join(dir, `aidr-ios-${name}.mp4`);
    if (!existsSync(mp4)) throw new Error(`not rendered: ${name}`);
    const video = stage(mp4, `aidr-ios-${name}`, ".mp4");
    const cover = stage(
      join(dir, `cover-${name}.png`),
      `cover-${name}`,
      ".png"
    );
    const thumb =
      shape === "16x9"
        ? stage(
            join(dir, `cover-${name}-1280.png`),
            `cover-${name}-1280`,
            ".png"
          )
        : null;
    body +=
      "<h3>" +
      esc(label) +
      " · " +
      seconds(mp4) +
      ' s</h3><video class="' +
      (shape === "9x16" ? "tall" : "") +
      '" controls playsinline preload="metadata" poster="' +
      cover +
      '" src="' +
      video +
      '"></video>' +
      '<p><a href="' +
      video +
      '" download>Download ' +
      video +
      '</a> · <a href="' +
      cover +
      '" download>cover</a>' +
      (thumb
        ? ` · <a href="${thumb}" download>YouTube thumbnail 1280x720</a>`
        : "") +
      "</p>\n";
  }
  body += `<details><summary>Post copy (TestFlight beta wording)</summary><pre>${esc(section(later, cut))}</pre></details>\n`;
  body += `<details><summary>Post copy for after approval. Do not use before the app is live.</summary><pre>${esc(section(after, cut))}</pre></details>\n`;
}
writeFileSync(
  join(out, "index.html"),
  `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow">
<title>AI;DR iPhone launch: more cuts, preview</title>
<style>body{font:16px/1.5 -apple-system,system-ui,sans-serif;margin:0;padding:20px;background:#f7f7f5;color:#0a0a0a;max-width:900px;margin:auto}h1{font-size:22px}h2{font-size:19px;margin-top:40px;border-top:2px solid #0a0a0a;padding-top:16px}h3{font-size:16px;margin-top:24px}video{width:100%;border-radius:12px;background:#0a0a0a;display:block}.tall{max-width:360px}a{color:#0a0a0a}p.n{color:#555;font-size:14px}pre{white-space:pre-wrap;font:14px/1.5 ui-monospace,monospace;background:#fff;padding:14px;border-radius:10px}summary{cursor:pointer;margin:10px 0}</style>
<h1>AI;DR for iPhone: three more cuts, preview</h1>
<p class="n">Private preview, not posted anywhere. Every phone screen is a real capture of the app on the 5 December 2026 edition. All cuts say TestFlight beta. To save a file on iPhone: press and hold its download link, then "Download Linked File".</p>
${body}</html>
`
);
console.log("built", out, files.length + 1, "files");
if (!prefix) process.exit(0);
const TYPES = {
  ".mp4": "video/mp4",
  ".png": "image/png",
  ".html": "text/html; charset=utf-8",
};
for (const name of [...files, "index.html"]) {
  execFileSync(
    "pnpm",
    [
      "exec",
      "wrangler",
      "r2",
      "object",
      "put",
      `aidr-og/${prefix}/${name}`,
      `--file=${join(out, name)}`,
      `--content-type=${TYPES[name.slice(name.lastIndexOf("."))]}`,
      "--remote",
    ],
    { cwd: resolve(webDir), stdio: ["ignore", "ignore", "inherit"] }
  );
  console.log("uploaded", name);
}
