#!/usr/bin/env bash
# Rebuilds apps/web/public/media/providers/<slug>-v1.png, the lab marks that
# /api/models returns (worker/model-releases/logos.ts). The source is
# AnyRouter's provider set (https://anyrouter.dev/providers/<name>.svg); iOS
# cannot draw SVG, so each is rasterized to a 168 px PNG (56 pt at 3x).
#
# A file name is the cache key (public/_headers): to change a mark, bump
# -v1 to -v2 here and in logos.ts, and delete the old file in the same commit.
# Needs curl and cairosvg (pip install cairosvg).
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
ls -l "$out"
