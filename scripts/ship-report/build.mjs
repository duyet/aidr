#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const REPO = "duyet/aidr";
const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..", "..");
const CACHE = join(homedir(), ".cache", "aidr-ship-report");
const RUN_LIMIT = 60;

const COMPONENTS = [
  { key: "ios", name: "iPhone app", path: "apps/ios", tag: "ios-v" },
  { key: "web", name: "Website", path: "apps/web", tag: "web-v" },
  {
    key: "extension",
    name: "Chrome extension",
    path: "apps/extension",
    tag: "aidr-v",
  },
  { key: "email", name: "Email Worker", path: "apps/email", tag: "email-v" },
];

const sh = (cmd, args, opts = {}) =>
  execFileSync(cmd, args, {
    cwd: ROOT,
    encoding: "utf8",
    maxBuffer: 64 << 20,
    ...opts,
  });
const tryJSON = (s) => {
  try {
    return JSON.parse(s);
  } catch {
    return null;
  }
};

function runs() {
  const fields =
    "databaseId,number,headSha,headBranch,event,status,conclusion,createdAt,updatedAt";
  const list = JSON.parse(
    sh("gh", [
      "run",
      "list",
      "-R",
      REPO,
      "-w",
      "ios.yml",
      "-L",
      String(RUN_LIMIT),
      "--json",
      fields,
    ])
  );
  return list.map((r) => {
    const run = {
      id: r.databaseId,
      number: r.number,
      sha: r.headSha.slice(0, 8),
      branch: r.headBranch,
      event: r.event,
      status: r.status,
      conclusion: r.conclusion || null,
      createdAt: r.createdAt,
      minutes:
        r.status === "completed"
          ? Math.round(
              (Date.parse(r.updatedAt) - Date.parse(r.createdAt)) / 6000
            ) / 10
          : null,
      unit: null,
      ui: null,
      perf: null,
      failures: [],
    };
    if (r.status === "completed" && r.conclusion !== "cancelled")
      Object.assign(run, testSummary(r.databaseId));
    return run;
  });
}

function testSummary(id) {
  const dir = join(CACHE, "runs", String(id));
  if (!existsSync(join(dir, ".done"))) {
    mkdirSync(dir, { recursive: true });
    try {
      sh(
        "gh",
        [
          "run",
          "download",
          String(id),
          "-R",
          REPO,
          "-n",
          "test-summary",
          "-D",
          dir,
        ],
        { stdio: "ignore" }
      );
    } catch {}
    writeFileSync(join(dir, ".done"), "");
  }
  const out = { failures: [] };
  for (const kind of ["unit", "ui", "perf"]) {
    const f = join(dir, kind + ".json");
    const j = existsSync(f) ? tryJSON(readFileSync(f, "utf8")) : null;
    if (!j) continue;
    out[kind] = {
      result: j.result,
      total: j.totalTestCount,
      passed: j.passedTests,
      failed: j.failedTests,
      skipped: j.skippedTests,
      seconds:
        j.finishTime && j.startTime
          ? Math.round(j.finishTime - j.startTime)
          : null,
    };
    for (const t of j.testFailures ?? []) {
      out.failures.push({
        kind,
        test: t.testName ?? t.testIdentifierString ?? "?",
        message: String(t.failureText ?? "")
          .replace(/given input App element.*$/, "")
          .slice(0, 160),
      });
    }
  }
  return out;
}

function latestRelease() {
  try {
    const r = JSON.parse(
      sh(
        "gh",
        [
          "release",
          "view",
          "ios-latest",
          "-R",
          REPO,
          "--json",
          "tagName,publishedAt,body,assets",
        ],
        { stdio: ["ignore", "pipe", "ignore"] }
      )
    );
    const ipa = (r.assets ?? []).find((a) => a.name.endsWith(".ipa"));
    return {
      publishedAt: r.publishedAt,
      notes: r.body,
      ipaUrl: ipa?.url ?? null,
      ipaBytes: ipa?.size ?? null,
      updatedAt: ipa?.updatedAt ?? r.publishedAt,
    };
  } catch {
    return null;
  }
}

function perfHistory() {
  try {
    sh("git", ["fetch", "-q", "origin", "ios-metrics"], { stdio: "ignore" });
    return sh("git", ["show", "FETCH_HEAD:history.jsonl"], {
      stdio: ["ignore", "pipe", "ignore"],
    })
      .split("\n")
      .map(tryJSON)
      .filter(Boolean);
  } catch {
    return [];
  }
}

const unlink = (s) =>
  s
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\*\*/g, "")
    .replace(/\s*\(#\d+\)|\s*\([0-9a-f]{7,}\)/g, "")
    .trim();

function parseChangelog(file) {
  if (!existsSync(file)) return [];
  const releases = [];
  let rel = null,
    sec = null;
  for (const line of readFileSync(file, "utf8").split("\n")) {
    const h2 = line.match(/^##\s+(.*)$/);
    if (h2) {
      const v = h2[1].match(/\[?(\d+\.\d+\.\d+)\]?/);
      const d = h2[1].match(/\((\d{4}-\d{2}-\d{2})\)/);
      rel = { version: v ? v[1] : h2[1], date: d ? d[1] : null, sections: [] };
      sec = null;
      releases.push(rel);
      continue;
    }
    if (!rel) continue;
    const h3 = line.match(/^###\s+(.*)$/);
    if (h3) {
      sec = { title: h3[1].replace(/^[^\p{L}]+/u, ""), items: [] };
      rel.sections.push(sec);
      continue;
    }
    const item = line.match(/^[*-]\s+(.*)$/);
    if (item) {
      if (!sec) {
        sec = { title: "Notes", items: [] };
        rel.sections.push(sec);
      }
      sec.items.push(unlink(item[1]));
    } else if (/^\s{2,}\S/.test(line) && sec?.items.length) {
      sec.items[sec.items.length - 1] += " " + line.trim();
    }
  }
  return releases.slice(0, 10);
}

function unreleased(c) {
  let since = null;
  try {
    since = sh(
      "git",
      [
        "describe",
        "--tags",
        "--abbrev=0",
        "--match",
        c.tag + "*",
        "origin/master",
      ],
      { stdio: ["ignore", "pipe", "ignore"] }
    ).trim();
  } catch {}
  const range = since ? [since + "..origin/master"] : ["origin/master"];
  const log = sh("git", [
    "log",
    ...range,
    "--no-merges",
    "--date=short",
    "--format=%h%x09%ad%x09%s",
    "-n",
    "400",
    "--",
    c.path,
  ]);
  const out = [];
  for (const l of log.split("\n").filter(Boolean)) {
    const [sha, date, subject] = l.split("\t");
    const m = subject.match(
      /^(feat|fix|perf|refactor)(?:\(([^)]+)\))?!?:\s*(.*)$/
    );
    if (m)
      out.push({ sha, date, type: m[1], scope: m[2] ?? null, subject: m[3] });
  }
  return { since, commits: out.slice(0, 80) };
}

function components() {
  return COMPONENTS.map((c) => {
    const manifest = tryJSON(
      existsSync(join(ROOT, ".github", ".release-please-" + c.key + ".json"))
        ? readFileSync(
            join(ROOT, ".github", ".release-please-" + c.key + ".json"),
            "utf8"
          )
        : "null"
    );
    return {
      ...c,
      version: manifest?.[c.path] ?? null,
      releases: parseChangelog(join(ROOT, c.path, "CHANGELOG.md")),
      unreleased: unreleased(c),
    };
  });
}

const args = process.argv.slice(2);
const out = args[args.indexOf("--out") + 1];
if (!out || args.indexOf("--out") < 0) {
  console.error("usage: build.mjs --out <file.html>");
  process.exit(2);
}
sh("git", ["fetch", "-q", "origin", "master", "--tags"]);
const data = {
  generatedAt: new Date().toISOString(),
  repo: REPO,
  head: sh("git", ["rev-parse", "--short=8", "origin/master"]).trim(),
  latest: latestRelease(),
  runs: runs(),
  perf: perfHistory(),
  components: components(),
};
const json = JSON.stringify(data).replace(/</g, "\\u003c");
const html = readFileSync(join(HERE, "template.html"), "utf8").replace(
  "/*__DATA__*/null",
  json
);
writeFileSync(out, html);
console.log(
  JSON.stringify({
    out,
    bytes: html.length,
    runs: data.runs.length,
    perf: data.perf.length,
    components: data.components.map(
      (c) => c.key + ":" + c.releases.length + "/" + c.unreleased.commits.length
    ),
  })
);
