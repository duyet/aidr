// Preview a rendered daily MP4 locally, and optionally put the same file in R2.
//
//   node scripts/r2-preview.mjs --file editions/<date>/renders/<cut>.mp4
//   node scripts/r2-preview.mjs --file <mp4> --upload --date 2026-11-30 --lang en --fmt 16x9
//
// R2 network: egress to the internet is $0. Standard storage is $0.015 per
// GB-month after 10 GB. A write is a Class A op ($4.50 per million after 1
// million). A read is a Class B op ($0.36 per million after 10 million).
// Preview here streams the local file, so it does not spend a Class B read.

import { spawn } from "node:child_process";
import { createReadStream, statSync } from "node:fs";
import { createServer } from "node:http";
import path from "node:path";

export const R2_PRICE = {
  storagePerGbMonth: 0.015,
  freeStorageGb: 10,
  classAPerMillion: 4.5,
  freeClassA: 1_000_000,
  classBPerMillion: 0.36,
  freeClassB: 10_000_000,
  egressPerGb: 0,
};

/** Dollars past the Standard free tier. Egress is always zero. */
export function r2Bill({ gbMonth = 0, classA = 0, classB = 0 } = {}) {
  const storage =
    Math.max(0, gbMonth - R2_PRICE.freeStorageGb) * R2_PRICE.storagePerGbMonth;
  const writes =
    (Math.max(0, classA - R2_PRICE.freeClassA) / 1_000_000) *
    R2_PRICE.classAPerMillion;
  const reads =
    (Math.max(0, classB - R2_PRICE.freeClassB) / 1_000_000) *
    R2_PRICE.classBPerMillion;
  return { storage, writes, reads, egress: 0 };
}

/** One `Range: bytes=` span, or null for the whole file. */
export function parseRange(header, size) {
  if (!header) return null;
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.split(",")[0].trim());
  if (!match) return { unsatisfiable: true };
  const [, rawStart, rawEnd] = match;
  if (rawStart === "" && rawEnd === "") return { unsatisfiable: true };
  const start = rawStart === "" ? size - Number(rawEnd) : Number(rawStart);
  let end = rawEnd === "" || rawStart === "" ? size - 1 : Number(rawEnd);
  if (!Number.isInteger(start) || !Number.isInteger(end))
    return { unsatisfiable: true };
  if (start < 0 || end < 0 || start >= size || start > end)
    return { unsatisfiable: true };
  end = Math.min(end, size - 1);
  return { start, end };
}

export function objectKey({ date, lang, fmt }) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date))
    throw new Error(`date must be YYYY-MM-DD, got ${date}`);
  if (!/^[a-z0-9]+$/.test(lang) || !/^[0-9x]+$/.test(fmt))
    throw new Error("lang and fmt must be plain tokens");
  return `daily/${date}/${lang}-${fmt}.mp4`;
}

export function startPreview(file, { port = 0 } = {}) {
  const size = statSync(file).size;
  const server = createServer((req, res) => {
    if (req.url === "/" || req.url === "/index.html") {
      const page = `<!doctype html><meta charset="utf-8"><title>Daily preview</title>
<video src="/video" controls autoplay style="width:min(100%,960px)"></video>`;
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(page);
      return;
    }
    if (req.url !== "/video") {
      res.writeHead(404);
      res.end();
      return;
    }
    const range = parseRange(req.headers.range, size);
    if (range?.unsatisfiable) {
      res.writeHead(416, { "content-range": `bytes */${size}` });
      res.end();
      return;
    }
    const start = range?.start ?? 0;
    const end = range?.end ?? size - 1;
    const status = range ? 206 : 200;
    const headers = {
      "content-type": "video/mp4",
      "accept-ranges": "bytes",
      "content-length": end - start + 1,
    };
    if (range) headers["content-range"] = `bytes ${start}-${end}/${size}`;
    res.writeHead(status, headers);
    if (req.method === "HEAD") {
      res.end();
      return;
    }
    createReadStream(file, { start, end }).pipe(res);
  });
  return new Promise((resolve) => {
    server.listen(port, "127.0.0.1", () => {
      const address = server.address();
      resolve({ server, url: `http://127.0.0.1:${address.port}/`, size });
    });
  });
}

function arg(name, argv) {
  const index = argv.indexOf(`--${name}`);
  if (index === -1) return undefined;
  return argv[index + 1];
}

export async function uploadToR2(
  file,
  key,
  { bucket = process.env.R2_BUCKET || "aidr-daily" } = {}
) {
  const target = `${bucket}/${key}`;
  await new Promise((resolve, reject) => {
    const child = spawn(
      "pnpm",
      [
        "exec",
        "wrangler",
        "r2",
        "object",
        "put",
        target,
        `--file=${file}`,
        "--content-type=video/mp4",
      ],
      { stdio: "inherit" }
    );
    child.on("exit", (code) =>
      code === 0
        ? resolve()
        : reject(new Error(`wrangler r2 object put exited ${code}`))
    );
  });
  return target;
}

async function cli(argv) {
  const file = arg("file", argv);
  if (!file) throw new Error("pass --file <mp4>");
  const bytes = statSync(file).size;
  const bill = r2Bill({ gbMonth: bytes / 1e9, classA: 1, classB: 0 });
  console.log(
    `R2: egress $0. This file is ${(bytes / 1e6).toFixed(1)} MB. ` +
      `One store of it, after the 10 GB free tier, is about $${bill.storage.toFixed(4)} a month. ` +
      `The put is one Class A request.`
  );
  if (argv.includes("--upload")) {
    const key = objectKey({
      date: arg("date", argv),
      lang: arg("lang", argv) || "en",
      fmt: arg("fmt", argv) || "16x9",
    });
    const target = await uploadToR2(path.resolve(file), key);
    console.log(`uploaded ${target}`);
  }
  const preview = await startPreview(path.resolve(file), {
    port: Number(arg("port", argv) || 8788),
  });
  console.log(`preview ${preview.url}`);
  await new Promise(() => {});
}

if (process.argv[1]?.endsWith("r2-preview.mjs")) {
  cli(process.argv.slice(2)).catch((error) => {
    console.error(error.message || error);
    process.exit(1);
  });
}
