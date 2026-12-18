#!/usr/bin/env node
// Generate this film's music bed and effects with ElevenLabs (prompts in data/sound.json).
// A file that exists is kept; delete it to regenerate. Effects quieter than -3.5 dBFS are raised to -3.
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
const API = "https://api.elevenlabs.io/v1";

async function save(url, body, file) {
  if (existsSync(file)) return;
  const res = await fetch(url, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`ElevenLabs ${res.status}: ${await res.text()}`);
  writeFileSync(file, Buffer.from(await res.arrayBuffer()));
  console.log("saved", file);
}

// One request at a time: the plan allows 4 concurrent requests and other projects share it.
await save(
  `${API}/music?output_format=mp3_44100_128`,
  { prompt: plan.music.prompt, music_length_ms: plan.music.seconds * 1000 },
  join(ROOT, "assets/music/bed.mp3")
);
for (const [name, { prompt, seconds }] of Object.entries(plan.sfx))
  await save(
    `${API}/sound-generation?output_format=mp3_44100_128`,
    { text: prompt, duration_seconds: seconds, prompt_influence: 0.6 },
    join(ROOT, "assets/sfx", `${name}.mp3`)
  );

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
