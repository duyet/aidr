#!/usr/bin/env node
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import {
  findReel,
  makeReelCopy,
  postReel,
  reelCaption,
  reelConfig,
  reelCopyPath,
  reelEncodeArgs,
  reelProblems,
} from "./facebook-reel.mjs";
import { gateVideo, lintText, probeStreams, scriptTexts } from "./gate.mjs";
import { cutFor, isWeekly, LANGS } from "./lang.mjs";
import {
  addRows,
  attachTodo,
  dayPageIds,
  dayVideoArgs,
  dayVideoPostedArgs,
  finishSteps,
  finishTodo,
  needsRender,
  parseUpload,
  pendingSteps,
  seedIds,
  telegramTodo,
  uploadArgs,
  uploadTodo,
  viPageCut,
} from "./status.mjs";
import {
  chatFor,
  envVar,
  makeTelegramCopy,
  makeThumbnail,
  sendVideo,
  telegramPost,
  telegramYoutubeId,
  tgCopyPath,
  tgEncodeArgs,
} from "./telegram-video.mjs";

const ROOT = resolve(import.meta.dirname, "..");
const REPO = resolve(ROOT, "../..");
const STEPS = ["render", "gate", "upload", "attach", "facebook", "telegram"];
const DEFAULT_STEPS = ["render", "upload", "attach", "telegram"];
const argv = process.argv.slice(2);
const date = argv[0];
if (!/^\d{4}-\d{2}-\d{2}$/.test(date ?? "") && !isWeekly(date ?? ""))
  throw new Error(
    "usage: publish.mjs <date | week-YYYY-Www> [--lang en,vi,visub] [--steps render,gate,upload,attach,facebook,telegram] [--no-voice] [--chat <id>] [--prod] [--telegram-fmt 16x9|9x16] [--telegram-mode video|card] [--dry-run] [--uploader chrome|api] [--privacy private|unlisted|public]"
  );
const flag = (n) => (argv.includes(n) ? argv[argv.indexOf(n) + 1] : null);
const list = (n, all) => (flag(n) ? flag(n).split(",").filter(Boolean) : all);
const langs = list("--lang", ["en", "vi"]).sort(
  (a, b) => LANGS.indexOf(a) - LANGS.indexOf(b)
);
const steps = list("--steps", DEFAULT_STEPS);
const uploader =
  flag("--uploader") ??
  (process.env.YOUTUBE_REFRESH_TOKEN || process.env.YOUTUBE_BROKER_SECRET
    ? "api"
    : "chrome");
const privacy = flag("--privacy") ?? "public";
const dry = argv.includes("--dry-run");
const prod = argv.includes("--prod");
const noVoice = argv.includes("--no-voice");
const renderPublished = argv.includes("--render-published");
const tgFmt = flag("--telegram-fmt") ?? "16x9";
const tgMode = flag("--telegram-mode") ?? "video";
if (!["16x9", "9x16"].includes(tgFmt))
  throw new Error(`--telegram-fmt ${tgFmt}: 16x9 | 9x16`);
if (!["video", "card"].includes(tgMode))
  throw new Error(`--telegram-mode ${tgMode}: video | card`);
for (const l of langs)
  if (!LANGS.includes(l)) throw new Error(`--lang ${l}: ${LANGS.join(" | ")}`);
if (!["chrome", "api"].includes(uploader))
  throw new Error(`--uploader ${uploader}: chrome | api`);
if (!["private", "unlisted", "public"].includes(privacy))
  throw new Error(`--privacy ${privacy}: private | unlisted | public`);
const checkOnly = steps.length === 1 && steps[0] === "check";
if (!checkOnly)
  for (const s of steps)
    if (!STEPS.includes(s))
      throw new Error(`--steps ${s}: check | ${STEPS.join(" | ")}`);

const weekly = isWeekly(date);
if (
  weekly &&
  (checkOnly || steps.some((s) => s !== "render") || !argv.includes("--steps"))
) {
  console.error(
    `✗ ${date}: ${checkOnly ? "--steps check" : "upload, attach and telegram"} are not wired for weekly editions yet (planned). Use --steps render (and --dry-run).`
  );
  process.exit(1);
}

const dir = join(ROOT, "editions", date);
const statusPath = join(dir, "STATUS.json");
const config = JSON.parse(readFileSync(join(ROOT, "config.json"), "utf8"));
const q = (a) => (/^[\w./:=@,-]+$/.test(a) ? a : JSON.stringify(a));
const show = (cmd, args) => console.log(`$ ${[cmd, ...args].map(q).join(" ")}`);

function run(cmd, args, opts = {}) {
  show(cmd, args);
  if (dry) return "";
  const r = spawnSync(cmd, args, {
    cwd: opts.cwd ?? ROOT,
    encoding: "utf8",
    stdio: ["inherit", "pipe", "inherit"],
    maxBuffer: 64 << 20,
  });
  if (r.stdout) process.stdout.write(r.stdout);
  if (r.status !== 0)
    throw Object.assign(new Error(`${cmd} exited ${r.status}`), {
      stdout: r.stdout ?? "",
    });
  return r.stdout;
}

const draft = (l) => {
  const file = join(dir, cutFor(l).script);
  if (!existsSync(file)) return `${file} is missing`;
  const bad = readFileSync(file, "utf8")
    .split("\n")
    .filter((s) => s.includes("TODO") || s.includes('"_bullet"'));
  return bad.length
    ? `${file} is still a draft (${bad.length} TODO/_bullet lines)`
    : null;
};
const problems = checkOnly ? [] : langs.map(draft).filter(Boolean);
if (problems.length) {
  console.error(
    `✗ The newsroom writing pass (an agent) is required first; publish.mjs does not write scripts:\n  ${problems.join("\n  ")}\n` +
      "  English: node scripts/new.mjs, then rewrite script.json. Vietnamese: write script.vi.json from text_vi."
  );
  process.exit(1);
}

const rows = existsSync(statusPath)
  ? JSON.parse(readFileSync(statusPath, "utf8"))
  : [];
const save = () =>
  !dry &&
  !checkOnly &&
  writeFileSync(statusPath, `${JSON.stringify(rows, null, 2)}\n`);
addRows(rows, { date, langs, config, dir });
const mine = rows.filter((r) => langs.includes(r.lang));
const byLang = (l) => mine.filter((r) => r.lang === l);
const probe = (file, ...a) =>
  execFileSync("ffprobe", ["-v", "error", ...a, file], {
    encoding: "utf8",
  }).trim();

function ytTitle(l) {
  const md = readFileSync(join(dir, "posts.md"), "utf8");
  const block =
    md.match(
      new RegExp(`<!-- posts:${l} -->[\\s\\S]*?<!-- /posts:${l} -->`)
    )?.[0] ?? "";
  return block.match(/\*\*Title\*\*[^\n]*\n\n([^\n]+)/)?.[1]?.trim() ?? null;
}

const find = (v, key) => {
  if (v && typeof v === "object") {
    if (key in v) return v[key];
    for (const x of Object.values(v)) {
      const r = find(x, key);
      if (r !== undefined) return r;
    }
  }
};
const lastJson = (text) => {
  for (const line of text.trim().split("\n").reverse())
    try {
      return JSON.parse(line);
    } catch {}
  return null;
};

const summary = (what, targets) =>
  console.log(
    `\n▶ ${what}: ${targets.length ? targets.join(", ") : "nothing to do"}`
  );

if (checkOnly) {
  const left = uploadTodo(rows, langs, await seedFromSite());
  if (!left.length) {
    console.log(
      `✓ ${date}: every cut is already on the day page; nothing to publish`
    );
    process.exit(3);
  }
  console.log(`▶ ${date}: to publish: ${left.map((r) => r.cut).join(", ")}`);
  process.exit(0);
}

if (steps.includes("render")) {
  await seedFromSite();
  const rendered = new Set();
  for (const l of langs) {
    const todo = byLang(l).filter((r) =>
      needsRender(r, { renderPublished, exists: existsSync })
    );
    summary(
      `render ${l}`,
      todo.map((r) => r.cut)
    );
    if (!todo.length) continue;
    if (!dry) {
      for (const r of todo) r.state = "rendering";
      save();
    }
    run(process.execPath, [
      join(ROOT, "scripts/daily.mjs"),
      date,
      ...cutFor(l).args,
      "--render",
      ...(noVoice ? ["--no-voice"] : []),
    ]);
    for (const r of todo) rendered.add(r.cut);
  }
  for (const r of mine) {
    if (dry) continue;
    if (!existsSync(r.path)) continue;
    r.duration = Number(
      Number(
        probe(r.path, "-show_entries", "format=duration", "-of", "csv=p=0")
      ).toFixed(2)
    );
    r.sizeMB = Number((statSync(r.path).size / 1e6).toFixed(1));
    if (!["uploaded", "attached", "posted"].includes(r.state))
      r.state = "rendered";
    const tl = join(dir, cutFor(r.lang).timeline);
    if ((rendered.has(r.cut) || r.voice === undefined) && existsSync(tl))
      r.voice = JSON.parse(readFileSync(tl, "utf8")).voice !== false;
  }
  save();
}

if (steps.includes("gate")) {
  summary(
    "gate",
    mine.map((r) => r.cut)
  );
  const hard = [];
  for (const l of langs) {
    const file = join(dir, cutFor(l).script);
    for (const [label, text] of scriptTexts(
      JSON.parse(readFileSync(file, "utf8"))
    ))
      hard.push(...lintText(`${cutFor(l).script} ${label}`, text));
  }
  if (langs.includes("en") && existsSync(join(dir, "posts.md")))
    hard.push(
      ...lintText(
        "posts.md facebook",
        reelCaption(readFileSync(join(dir, "posts.md"), "utf8"), date, "en")
      )
    );
  for (const r of mine) {
    if (dry) {
      console.log(`  ffprobe ${r.path}`);
      continue;
    }
    if (!existsSync(r.path)) {
      hard.push(`${r.cut}: not rendered`);
      continue;
    }
    const p = gateVideo(probeStreams(r.path), "any");
    hard.push(...p.map((x) => `${r.cut}: ${x}`));
    if (r.lang === "en" && r.fmt === "9x16" && !p.length) {
      const reel = reelProblems(makeReelCopy(r.path), "-");
      r.reelGate = reel.length ? reel : "ok";
      console.log(
        `  ${r.cut} reel copy: ${reel.length ? `✗ ${reel.join("; ")}` : "✓"}`
      );
    }
  }
  save();
  if (hard.length) throw new Error(`gate failed:\n  ${hard.join("\n  ")}`);
  console.log("✓ gate");
}

function subsTitle() {
  const file = join(dir, cutFor("visub").subs.json);
  return existsSync(file)
    ? (JSON.parse(readFileSync(file, "utf8")).title ?? null)
    : null;
}

const titleFor = (l) => (l === "visub" ? subsTitle() : ytTitle(l));

async function seedFromSite() {
  if (weekly) return null;
  const pages = { en: await dayPageIds(date, "en") };
  if (langs.some((l) => cutFor(l).page === "vi"))
    pages.vi = await dayPageIds(date, "vi");
  for (const l of langs) {
    const ids = seedIds(l, pages, rows);
    for (const r of byLang(l)) {
      const id = ids[r.fmt];
      if (!id || r.youtube?.id) continue;
      if (rows.some((o) => o.lang !== l && o.youtube?.id === id)) continue;
      console.log(
        `  ${r.cut}: already on ${date} day page as ${id}, skipping upload`
      );
      r.youtube = { id, url: `https://youtu.be/${id}`, seeded: true };
      r.attached = true;
      if (!["posted"].includes(r.state)) r.state = "attached";
    }
  }
  if (!dry) save();
  return pages.vi ? viPageCut(pages, rows) : null;
}

const voiceWins = (r) =>
  console.log(
    `  ${r.cut}: the Vietnamese-voice cut is the day's Vietnamese video; not uploading or attaching the subtitled cut`
  );

function showMeta(args) {
  const at = (f) => args[args.indexOf(f) + 1];
  const meta = at("--meta");
  if (!existsSync(meta))
    return console.log(`  ${meta}: written before the upload`);
  const bin = join(REPO, ".agents/skills/aidr-youtube-upload/bin/yt-meta.py");
  const m = JSON.parse(
    execFileSync(
      "python3",
      [
        "-I",
        bin,
        meta.endsWith(".json") ? "--json" : "--daily",
        meta,
        "--lang",
        at("--lang"),
        "--kind",
        at("--kind"),
      ],
      { encoding: "utf8" }
    )
  );
  console.log(
    `  title: ${m.title}\n  defaultLanguage: ${at("--lang")} · defaultAudioLanguage: ${at("--audio-lang")}\n  tags: ${m.tags}\n  description:\n${m.desc.replace(/^/gm, "    ")}`
  );
}

if (steps.includes("upload")) {
  const viPage = await seedFromSite();
  const todo = uploadTodo(rows, langs, viPage);
  const finishing = finishTodo(rows, langs);
  if (finishing.length && uploader !== "api")
    throw new Error(
      `${finishing.map((r) => r.cut).join(", ")}: on YouTube but missing ${finishing.flatMap((r) => r.youtube.pending).join("/")}; finish them with --uploader api`
    );
  for (const r of mine.filter(
    (r) => r.lang === "visub" && !r.youtube?.id && !todo.includes(r)
  ))
    voiceWins(r);
  summary(
    uploader === "api"
      ? `upload to YouTube (${privacy}, Data API)`
      : "upload to YouTube (public, owner's Chrome)",
    [...finishing, ...todo].map((r) => r.cut)
  );
  for (const r of [...finishing, ...todo]) {
    if (!dry && !r.youtube?.pending && !existsSync(r.path))
      throw new Error(
        `${r.cut}: ${r.path} is not rendered; run --steps render`
      );
    const args = uploadArgs(r, dir);
    const bin = join(
      REPO,
      ".agents/skills/aidr-youtube-upload/bin",
      uploader === "api" ? "yt-upload-api.mjs" : "yt-upload"
    );
    if (uploader === "api") args.push("--privacy", privacy);
    if (r.youtube?.pending)
      args.push(
        "--finish",
        r.youtube.id,
        "--steps",
        r.youtube.pending.join(",")
      );
    let out = "";
    let failed = null;
    try {
      if (r.lang === "visub")
        run(process.execPath, [
          join(ROOT, "scripts/visub.mjs"),
          date,
          "--youtube",
        ]);
    } catch (e) {
      failed = new Error(
        `the Vietnamese YouTube metadata (visub.mjs --youtube) failed: ${e.message}; see the log above`
      );
    }
    try {
      if (!failed) out = run(bin, args);
    } catch (e) {
      out = e.stdout ?? "";
      failed = e;
    }
    if (dry) {
      showMeta(args);
      continue;
    }
    const up = parseUpload(out);
    const needed = r.youtube?.pending ?? finishSteps(r, privacy);
    if (up.id) {
      r.youtube = {
        id: up.id,
        url: up.url ?? `https://youtu.be/${up.id}`,
        oembed: up.oembed,
      };
      r.state = "uploaded";
      if (uploader === "api") {
        const left = pendingSteps(needed, up);
        if (left.length) r.youtube.pending = left;
      }
    }
    if (failed || !up.id) {
      const why = up.fail ?? failed?.message ?? "the uploader printed no ID=";
      r.uploadError = { at: new Date().toISOString(), why };
      save();
      const left = r.youtube?.pending;
      throw new Error(
        `${r.cut}: upload failed: ${why}${r.youtube?.id ? ` (video ${r.youtube.id} is on YouTube and recorded; a rerun does not upload it again${left?.length ? ` and retries ${left.join("/")}` : ""})` : ""}`
      );
    }
    delete r.uploadError;
    save();
  }
}

if (steps.includes("attach")) {
  const viPage = await seedFromSite();
  const todo = attachTodo(rows, langs, { viPage, dry });
  for (const r of mine.filter(
    (r) =>
      r.lang === "visub" &&
      r.youtube?.id &&
      !r.attached &&
      !todo.includes("visub")
  ))
    voiceWins(r);
  summary("attach to the day page", todo);
  for (const l of todo) {
    const page = cutFor(l).page;
    if (!dry && byLang(l).some((r) => !r.youtube?.id))
      throw new Error(
        `${l}: every cut (${byLang(l)
          .map((r) => r.fmt)
          .join(", ")}) needs a YouTube id to attach; run --steps upload`
      );
    const out = run(
      "pnpm",
      [
        "--filter",
        "@aidr/web",
        "agent",
        ...dayVideoArgs({ date, lang: l, rows: byLang(l), title: titleFor(l) }),
      ],
      { cwd: REPO }
    );
    if (
      !dry &&
      !out.includes(`"lang": "${page}"`) &&
      !out.includes(`"lang":"${page}"`)
    )
      throw new Error(
        `${l}: the day-video response has no lang=${page}; is the per-language Worker (migration 0052) deployed?`
      );
    for (const r of dry ? [] : byLang(l)) {
      r.attached = true;
      if (r.state === "uploaded") r.state = "attached";
    }
    save();
  }
}

if (steps.includes("facebook")) {
  const target = mine.find((r) => r.lang === "en" && r.fmt === "9x16");
  if (langs.includes("vi"))
    console.log("  facebook: the Page is English; the vi cut is not posted");
  summary(
    "facebook reel (PRODUCTION Page)",
    target && !target.facebook?.published ? [target.cut] : []
  );
  if (target && !target.facebook?.published) {
    if (!prod && !dry)
      throw new Error(
        "facebook posts to the real Page (there is no staging Page): add --prod"
      );
    const description = reelCaption(
      readFileSync(join(dir, "posts.md"), "utf8"),
      date,
      "en"
    );
    const marker = `aidr.today/date/${date}`;
    if (dry) {
      show(
        process.env.FFMPEG || "ffmpeg",
        reelEncodeArgs(target.path, reelCopyPath(target.path))
      );
      console.log(
        `  gate ${reelCopyPath(target.path)}; skip if a Page Reel mentions ${marker}; POST video_reels start → rupload → finish PUBLISHED\n  description:\n${description.replace(/^/gm, "    ")}`
      );
    } else {
      if (!existsSync(target.path))
        throw new Error(`${target.cut}: not rendered; run --steps render`);
      const copy = makeReelCopy(target.path);
      const problems = reelProblems(copy, description);
      if (problems.length)
        throw new Error(
          `${target.cut}: the Reel gate failed, not posting:\n  ${problems.join("\n  ")}`
        );
      const cfg = reelConfig(envVar);
      const found = target.facebook?.video_id
        ? null
        : await findReel({ ...cfg, marker });
      if (found) {
        console.log(
          `  ${target.cut}: already on the Page as reel ${found.id}; not posting again`
        );
        target.facebook = { id: found.id, published: true, seeded: true };
      } else {
        const out = await postReel({
          ...cfg,
          file: copy,
          description,
          marker,
          resumeVideoId: target.facebook?.video_id,
          onVideoId: (id) => {
            target.facebook = { video_id: id, published: false };
            save();
          },
        });
        target.facebook = {
          id: out.videoId,
          video_id: out.videoId,
          published: true,
          url: `https://www.facebook.com/reel/${out.videoId}`,
        };
      }
      save();
    }
  }
}

if (steps.includes("telegram")) {
  const override = flag("--chat");
  const staging = envVar("TELEGRAM_STAGING_CHAT_ID");
  if (!prod && !override && !staging && !dry)
    throw new Error(
      "no staging chat: set TELEGRAM_STAGING_CHAT_ID (.env.local), pass --chat <id>, or --prod"
    );
  const real = prod && !override;
  const where = real
    ? "PRODUCTION channels"
    : `chat ${override ?? staging ?? "$TELEGRAM_STAGING_CHAT_ID"}${prod ? "" : " (staging)"}`;
  const fmt = tgMode === "card" ? "16x9" : tgFmt;
  const tgLangs =
    tgMode === "card" ? langs.filter((l) => !cutFor(l).subs) : langs;
  const todo = telegramTodo(rows, tgLangs, fmt);
  for (const r of mine.filter(
    (r) =>
      r.lang === "visub" && r.fmt === fmt && !r.telegram && !todo.includes(r)
  ))
    console.log(
      `  ${r.cut}: the Vietnamese-voice cut is already on the channel; not posting the subtitled cut`
    );
  summary(
    `telegram ${tgMode === "card" ? "card" : `video ${fmt}`} → ${where}`,
    todo.map((r) => r.cut)
  );
  const token = envVar("TELEGRAM_BOT_TOKEN");
  if (tgMode === "video" && todo.length && !token && !dry)
    throw new Error("TELEGRAM_BOT_TOKEN is not set (env or .env.local)");
  const record = (target, sent) => {
    if (real) {
      target.telegram = sent;
      target.state = "posted";
    } else target.telegramTest = sent;
    save();
  };
  for (const target of todo) {
    const l = target.lang;
    const chat = chatFor(l, { override, prod, staging });
    if (tgMode === "card") {
      const args = [
        "--filter",
        "@aidr/web",
        "agent",
        "day-video-telegram",
        date,
        "--lang",
        l,
      ];
      if (chat) args.push("--chat", chat);
      const out = run("pnpm", args, { cwd: REPO });
      if (dry) continue;
      const json = lastJson(out);
      const message_id = find(json, "message_id");
      if (message_id === undefined)
        throw new Error(`${l}: no message_id in day-video-telegram output`);
      record(target, {
        chat_id: find(json, "chat_id") ?? chat ?? "prod",
        message_id,
      });
      continue;
    }
    const youtubeId = await telegramYoutubeId(
      target,
      rows,
      async () => (await dayPageIds(date, "en"))["16x9"]
    );
    const title = titleFor(l);
    const { caption, replyMarkup } = telegramPost({
      date,
      lang: l,
      title,
      youtubeId,
    });
    const copy = tgCopyPath(target.path);
    if (dry) {
      show(
        process.env.FFMPEG || "ffmpeg",
        tgEncodeArgs(target.path, copy, fmt)
      );
      console.log(
        `  sendVideo ${target.cut} → ${chat}: ${caption} ${JSON.stringify(replyMarkup)}`
      );
      continue;
    }
    if (!existsSync(target.path) || !existsSync(target.cover))
      throw new Error(`${target.cut}: not rendered; run --steps render`);
    const tg = makeTelegramCopy(target.path, fmt);
    const thumb = makeThumbnail(
      target.cover,
      join(dirname(tg), `thumb-${target.cut}.jpg`)
    );
    show("sendVideo", [
      target.cut,
      "→",
      String(chat),
      `${(statSync(tg).size / 1e6).toFixed(1)}MB`,
    ]);
    const sent = await sendVideo({
      token,
      chatId: chat,
      file: tg,
      thumb,
      caption,
      replyMarkup,
    });
    record(target, { ...sent, file: "video" });
  }
  const unrecorded = [];
  for (const r of real ? mine.filter((r) => r.telegram) : []) {
    try {
      run(
        "pnpm",
        ["--filter", "@aidr/web", "agent", ...dayVideoPostedArgs(date, r)],
        { cwd: REPO }
      );
    } catch (error) {
      console.error(`  ${r.cut}: posted, but not recorded: ${error.message}`);
      unrecorded.push(r.cut);
    }
  }
  if (unrecorded.length)
    throw new Error(
      `${unrecorded.join(", ")}: posted, but not recorded for the day video watchdog; rerun --steps telegram --prod to record`
    );
}

console.log(`\n${dry ? "(dry run, nothing executed)\n" : ""}STATUS ${date}`);
for (const r of mine) {
  const bits = [
    r.state,
    r.voice !== undefined && (r.voice ? "voice" : "no voice"),
    r.duration && `${r.duration}s ${r.sizeMB}MB`,
    r.youtube?.url,
    r.uploadError &&
      `${r.youtube?.id ? "upload step failed after the upload" : "upload failed"}: ${r.uploadError.why}`,
    r.attached && "attached",
    r.facebook?.published && `facebook reel ${r.facebook.id}`,
    r.telegram && `telegram ${r.telegram.chat_id}/${r.telegram.message_id}`,
    r.telegramTest &&
      `telegram test ${r.telegramTest.chat_id}/${r.telegramTest.message_id}`,
  ].filter(Boolean);
  console.log(`  ${r.cut}: ${bits.join(" · ")}`);
}
