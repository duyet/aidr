#!/usr/bin/env bash
# Rebuilds apps/web/public/media/providers/<slug>-v1.png, the lab marks that
# /api/models returns (worker/model-releases/logos.ts). The source is
# AnyRouter's provider set (https://anyrouter.dev/providers/<name>.svg); iOS
# cannot draw SVG, so each is rasterized to a 168 px PNG (56 pt at 3x).
#
# A file name is the cache key (public/_headers): to change a mark, bump
# -v1 to -v2 here and in logos.ts, and delete the old file in the same commit.
#
# Six labs have no AnyRouter mark (Amazon, AI21, Reka, IBM, Stability, Black
# Forest Labs), so their Hugging Face organization avatar is saved the same way.
# Needs curl, cairosvg and Pillow (pip install cairosvg pillow).
set -euo pipefail
out="$(cd "$(dirname "$0")/.." && pwd)/public/media/providers"
mkdir -p "$out"
for pair in \
  openai:openai-color \
  anthropic:anthropic-color \
  google:google-color \
  meta:meta-color \
  mistral:mistral-color \
  xai:xai \
  deepseek:deepseek-color \
  qwen:qwen-color \
  microsoft:microsoft-color \
  nvidia:nvidia-color \
  cohere:cohere-color \
  moonshotai:moonshotai-color \
  zai:zai \
  minimax:minimax-color \
  bytedance:bytedance-color \
  tencent:tencent-color \
  apple:apple \
  thinkingmachines:thinkingmachines-color; do
  slug="${pair%%:*}"
  name="${pair#*:}"
  curl -fsSL "https://anyrouter.dev/providers/${name}.svg" |
    cairosvg - -f png -W 168 -H 168 -o "$out/${slug}-v1.png"
done
for pair in \
  amazon:amazon \
  ai21:ai21labs \
  reka:RekaAI \
  ibm:ibm \
  stability:stabilityai \
  blackforestlabs:black-forest-labs; do
  slug="${pair%%:*}"
  org="${pair#*:}"
  avatar="$(curl -fsSL "https://huggingface.co/api/organizations/${org}/avatar" |
    python3 -c 'import json,sys; print(json.load(sys.stdin)["avatarUrl"])')"
  curl -fsSL "$avatar" |
    python3 -c 'import io,sys; from PIL import Image; Image.open(io.BytesIO(sys.stdin.buffer.read())).convert("RGBA").resize((168, 168), Image.LANCZOS).save(sys.argv[1])' "$out/${slug}-v1.png"
done
ls -l "$out"
