#!/usr/bin/env node
// Generate this film's own effects and music bed with ElevenLabs (prompts in data/sound.json, credits in
// assets/sfx/CREDITS.md). A file that exists is kept; delete it to regenerate. Every effect is then peak-normalized
// to -3 dBFS if it is quieter than that.
//   ELEVENLABS_API_KEY=... node scripts/sound.mjs
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dirname, "..");
const plan = JSON.parse(readFileSync(join(ROOT, "data/sound.json"), "utf8"));
const headers = {
  "xi-api-key": process.env.ELEVENLABS_API_KEY,
  "Content-Type": "application/json",
};
const save = async (res, file) => {
  if (!res.ok) throw new Error(`ElevenLabs ${res.status}: ${await res.text()}`);
  writeFileSync(file, Buffer.from(await res.arrayBuffer()));
  console.log("✓", file);
};
for (const [name, { prompt, seconds }] of Object.entries(plan.sfx)) {
  const file = join(ROOT, "assets/sfx", `${name}.mp3`);
  if (existsSync(file)) continue;
  await save(
    await fetch(
      "https://api.elevenlabs.io/v1/sound-generation?output_format=mp3_44100_128",
      {
        method: "POST",
        headers,
        body: JSON.stringify({
          text: prompt,
          duration_seconds: seconds,
          prompt_influence: 0.6,
        }),
      }
    ),
    file
  );
}
// The engine's level varies by take (one came back peaking at -36 dBFS). Bring any effect under -3.5 dBFS up to -3.
for (const name of Object.keys(plan.sfx)) {
  const file = join(ROOT, "assets/sfx", `${name}.mp3`);
  const max = Number(
    /max_volume: (-?[\d.]+) dB/.exec(
      spawnSync("ffmpeg", [
        "-hide_banner",
        "-i",
        file,
        "-af",
        "volumedetect",
        "-f",
        "null",
        "-",
      ]).stderr.toString()
    )[1]
  );
  if (max >= -3.5) continue;
  const tmp = file.replace(/\.mp3$/, ".norm.mp3");
  execFileSync("ffmpeg", [
    "-v",
    "error",
    "-y",
    "-i",
    file,
    "-af",
    `volume=${(-3 - max).toFixed(1)}dB`,
    "-b:a",
    "192k",
    tmp,
  ]);
  renameSync(tmp, file);
  console.log("normalized", name, "from", max, "dBFS");
}
// The later cuts (data/cuts/) each have their own bed: plan.tracks, one file per name.
for (const [name, { prompt, seconds }] of Object.entries(plan.tracks ?? {})) {
  const file = join(ROOT, "assets/music", `${name}.mp3`);
  if (existsSync(file)) continue;
  await save(
    await fetch(
      "https://api.elevenlabs.io/v1/music?output_format=mp3_44100_128",
      {
        method: "POST",
        headers,
        body: JSON.stringify({ prompt, music_length_ms: seconds * 1000 }),
      }
    ),
    file
  );
}
const track = join(ROOT, "assets/music/track.mp3");
if (!existsSync(track))
  await save(
    await fetch(
      "https://api.elevenlabs.io/v1/music?output_format=mp3_44100_128",
      {
        method: "POST",
        headers,
        body: JSON.stringify({
          prompt: plan.music.prompt,
          music_length_ms: plan.music.seconds * 1000,
        }),
      }
    ),
    track
  );
