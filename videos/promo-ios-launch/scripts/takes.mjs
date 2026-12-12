#!/usr/bin/env node
// Voice one of the later cuts (data/cuts/<cut>.<lang>.json) and keep only takes that pass two checks: the take,
// transcribed back with ElevenLabs Scribe, says the line; and each part of it is read at the TVC rate. A take that
// fails is voiced again (eleven_v3 gives a new read each time), with the line's speed nudged when the rate is off;
// the speed that passed is written back to the script. After 3 misses a Vietnamese line moves to eleven_flash_v2_5.
//   ELEVENLABS_API_KEY=... node scripts/takes.mjs tour en
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dirname, "..");
const [cut, lang] = process.argv.slice(2);
const file = join(ROOT, "data/cuts", `${cut}.${lang}.json`);
const dir = join(ROOT, "assets/voice", cut, lang);
// Words per second, the review rubric's unit, over the speech itself: the timings stretch a line's last word over
// the take's trailing silence, so the last word ends where the audio falls under -40 dB. English words vary in
// length, so a slow word rate still passes when the syllable rate is a fast read (4.6 a second or more).
const RATE = lang === "vi" ? [3.2, 4.3] : [2.8, 3.35];
const syllables = (t) =>
  (
    t
      .toLowerCase()
      .replace(/[^a-z]/g, "")
      .replace(/e$/, "")
      .match(/[aeiouy]+/g) ?? [1]
  ).length;
const norm = (t) =>
  t
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
const NUM =
  lang === "vi"
    ? { 70: "bảy mươi", 8: "tám", 2: "hai" }
    : { 70: "seventy", 8: "eight", 2: "two" };
const spell = (t) => norm(t).replace(/\b(70|8|2)\b/g, (n) => NUM[n]);

async function scribe(wav) {
  const fd = new FormData();
  fd.append("model_id", "scribe_v1");
  fd.append("language_code", lang);
  fd.append("file", new Blob([readFileSync(wav)]), "take.wav");
  const res = await fetch("https://api.elevenlabs.io/v1/speech-to-text", {
    method: "POST",
    headers: { "xi-api-key": process.env.ELEVENLABS_API_KEY },
    body: fd,
  });
  if (!res.ok) throw new Error(`Scribe ${res.status}: ${await res.text()}`);
  return (await res.json()).text;
}

/** Seconds of the take before its trailing silence. */
function speechEnd(wav) {
  const log = spawnSync("ffmpeg", [
    "-hide_banner",
    "-i",
    wav,
    "-af",
    "areverse,silencedetect=noise=-40dB:d=0.02",
    "-f",
    "null",
    "-",
  ]).stderr.toString();
  const total = Number(
    /Duration: (\d+):(\d+):([\d.]+)/
      .exec(log)
      .slice(1)
      .reduce((s, v) => s * 60 + Number(v), 0)
  );
  // The audio is reversed, so a silence that starts at 0 is the take's tail.
  const tail = /silence_start: (-?[\d.]+)[\s\S]*?silence_end: ([\d.]+)/.exec(
    log
  );
  return total - (tail && Number(tail[1]) <= 0.01 ? Number(tail[2]) : 0);
}

/** Each part's words per second: a line with `split` is two parts, cut at that word. */
function rates(line, all, wav) {
  const words = all.map((w) => ({ ...w }));
  words.at(-1).end = Math.max(
    words.at(-1).start + 0.1,
    Math.min(words.at(-1).end, speechEnd(wav))
  );
  const parts = line.split
    ? [words.slice(0, line.split), words.slice(line.split)]
    : [words];
  return parts.map((p) => {
    const span = p.at(-1).end - p[0].start;
    return {
      n: p.length,
      span,
      rate: p.length / span,
      syl: p.reduce((n, w) => n + syllables(w.text), 0) / span,
    };
  });
}

const script = () => JSON.parse(readFileSync(file, "utf8"));
for (const id of script().lines.map((l) => l.id)) {
  for (let attempt = 1; ; attempt++) {
    const s = script();
    const line = s.lines.find((l) => l.id === id);
    const wav = join(dir, `${id}.wav`);
    // The first pass voices only what the script changed (voice.mjs keeps a cache); a retake drops the cached take.
    {
      const cacheFile = join(dir, "cache.json");
      if (attempt > 1 && existsSync(cacheFile)) {
        const cache = JSON.parse(readFileSync(cacheFile, "utf8"));
        delete cache[id];
        writeFileSync(cacheFile, JSON.stringify(cache, null, 2));
      }
      execFileSync(
        "node",
        [join(ROOT, "scripts/voice.mjs"), lang, "--script", file, "--out", dir],
        { stdio: "inherit" }
      );
    }
    const heard = await scribe(wav);
    const said = line.check
      ? new RegExp(line.check).test(norm(heard))
      : spell(heard) === spell(line.say ?? line.text);
    const words = JSON.parse(
      readFileSync(join(dir, `${id}.words.json`), "utf8")
    );
    // A spelled brand or link is read letter by letter: its word rate says nothing, so only the transcript is checked.
    // A part of one or two words is too short to rate. `max` caps a part's length in seconds, for a part that has
    // to end before a cut.
    const all = line.say ? [] : rates(line, words, wav);
    const r = all.filter((p) => p.n > 2);
    const long = all.some((p, i) => line.max?.[i] && p.span > line.max[i]);
    // A line can carry its own range (`rate`), for a short part a voice will not read faster.
    // A take whose last word runs to the file's last sample was cut off by the engine: voice it again.
    // (Its last 30 ms are louder than -35 dB.)
    const tail = /mean_volume: (-?[\d.]+|-inf)/.exec(
      spawnSync("ffmpeg", [
        "-hide_banner",
        "-sseof",
        "-0.03",
        "-i",
        wav,
        "-af",
        "volumedetect",
        "-f",
        "null",
        "-",
      ]).stderr.toString()
    );
    const cutOff = tail && tail[1] !== "-inf" && Number(tail[1]) > -35;
    const [lo, hi] = line.rate ?? RATE;
    const slow =
      long || r.some((p) => p.rate < lo && (lang === "vi" || p.syl < 4.6));
    const fast = !long && r.some((p) => p.rate > hi);
    console.log(
      cut,
      lang,
      id,
      "take",
      attempt,
      said ? "ok" : "MISHEARD",
      JSON.stringify(heard),
      r.map((p) => `${p.rate.toFixed(2)}w/${p.syl.toFixed(1)}syl`).join(" "),
      slow ? "slow" : fast ? "fast" : ""
    );
    if (cutOff)
      console.log(cut, lang, id, "take", attempt, "ends without silence");
    if (said && !slow && !fast && !cutOff) break;
    if (attempt >= 8)
      throw new Error(`${cut} ${lang} ${id}: no take passed in 8`);
    const speed = line.speed ?? s.speed;
    if (slow && !fast && speed < 1.2)
      line.speed = Math.min(1.2, +(speed + 0.07).toFixed(2));
    else if (fast && !slow && speed > 0.8)
      line.speed = Math.max(0.8, +(speed - 0.07).toFixed(2));
    if (!said && attempt % 3 === 0 && lang === "vi")
      line.model =
        (line.model ?? s.model) === "eleven_flash_v2_5"
          ? "eleven_v3"
          : "eleven_flash_v2_5";
    writeFileSync(file, `${JSON.stringify(s, null, 2)}\n`);
  }
}
