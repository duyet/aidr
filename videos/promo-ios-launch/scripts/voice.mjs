#!/usr/bin/env node
// Voice data/script.json (en) or data/script.vi.json (vi) with ElevenLabs into assets/voice/<lang>/<id>.wav
// and <id>.words.json. One announcer per language (`host`, from videos/brand/voices.json) with the
// script's own settings. A line is re-voiced only when its text, host, speed or settings change
// (assets/voice/<lang>/cache.json). Each line is loudness-normalized to -20 LUFS.
//   ELEVENLABS_API_KEY=... node scripts/voice.mjs [en|vi] [--host "Name"] [--out dir] [--script data/cuts/<cut>.<lang>.json]
// Needs ffmpeg on PATH. --host, --model and --out are for auditions.
// The script's `model` picks the engine (default eleven_multilingual_v2). Vietnamese needs a model that
// speaks it: multilingual v2 read these lines as non-Vietnamese sounds (Scribe heard Thai), while
// eleven_flash_v2_5 and eleven_v3 transcribed back word for word.
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dirname, "..");
const argv = process.argv.slice(2);
const opt = (name) =>
  argv.includes(name) ? argv[argv.indexOf(name) + 1] : undefined;
const lang = argv[0] === "vi" ? "vi" : "en";
const cast = JSON.parse(
  readFileSync(resolve(ROOT, "../brand/voices.json"), "utf8")
);
const script = JSON.parse(
  readFileSync(
    opt("--script")
      ? resolve(opt("--script"))
      : join(ROOT, lang === "vi" ? "data/script.vi.json" : "data/script.json"),
    "utf8"
  )
);
const dir = opt("--out") ?? join(ROOT, "assets/voice", lang);
const cacheFile = join(dir, "cache.json");
mkdirSync(dir, { recursive: true });
const cache = existsSync(cacheFile)
  ? JSON.parse(readFileSync(cacheFile, "utf8"))
  : {};

const name = opt("--host") ?? script.host;
const host = cast[lang].find((v) => v.name === name);
if (!host) throw new Error(`no ${lang} host named ${name}`);
const settings = JSON.stringify(script.settings);
const model = opt("--model") ?? script.model ?? "eleven_multilingual_v2";

/** One line to wav + word timings ([{ id, text, start, end }], from the API's character alignment). */
async function tts(text, wav, wordsOut, model, speed) {
  const body = {
    text,
    model_id: model,
    voice_settings: { ...script.settings, speed },
  };
  if (/_v2_5$/.test(model)) body.language_code = lang;
  const res = await fetch(
    `https://api.elevenlabs.io/v1/text-to-speech/${host.id}/with-timestamps?output_format=mp3_44100_128`,
    {
      method: "POST",
      headers: {
        "xi-api-key": process.env.ELEVENLABS_API_KEY,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    }
  );
  if (!res.ok) throw new Error(`ElevenLabs ${res.status}: ${await res.text()}`);
  const data = await res.json();
  writeFileSync(`${wav}.mp3`, Buffer.from(data.audio_base64, "base64"));
  execFileSync("ffmpeg", [
    "-v",
    "error",
    "-y",
    "-i",
    `${wav}.mp3`,
    "-ar",
    "48000",
    "-ac",
    "1",
    wav,
  ]);
  rmSync(`${wav}.mp3`);
  const {
    characters: ch,
    character_start_times_seconds: st,
    character_end_times_seconds: en,
  } = data.alignment;
  const words = [];
  let cur = null;
  ch.forEach((c, i) => {
    if (/\s/.test(c)) {
      cur = null;
      return;
    }
    if (!cur) {
      cur = { id: `w${words.length}`, text: "", start: st[i], end: en[i] };
      words.push(cur);
    }
    cur.text += c;
    cur.end = en[i];
  });
  writeFileSync(wordsOut, JSON.stringify(words, null, 2));
}

for (const line of script.lines) {
  const say = line.say ?? line.text;
  const use = line.model ?? model;
  const speed = line.speed ?? script.speed;
  const key = `${host.id}|${speed}|${settings}|${say}${use === "eleven_multilingual_v2" ? "" : `|${use}`}`;
  const wav = join(dir, `${line.id}.wav`);
  if (cache[line.id] === key && existsSync(wav)) continue;
  await tts(say, wav, join(dir, `${line.id}.words.json`), use, speed);
  const tmp = wav.replace(/\.wav$/, ".norm.wav");
  execFileSync("ffmpeg", [
    "-v",
    "error",
    "-y",
    "-i",
    wav,
    "-af",
    "loudnorm=I=-20:TP=-2:LRA=11",
    "-ar",
    "48000",
    tmp,
  ]);
  renameSync(tmp, wav);
  cache[line.id] = key;
  writeFileSync(cacheFile, JSON.stringify(cache, null, 2));
}
