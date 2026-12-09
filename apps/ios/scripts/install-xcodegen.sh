#!/usr/bin/env bash
# Installs one pinned XcodeGen release, checksum verified, and puts it on the
# PATH of the later steps (and prints the bin directory for the current one).
# To upgrade, change both values; the digest is on the release's asset list.
set -euo pipefail

version=2.49.0
sha256=ae5598b33a19ad1e23e775d6648f97375c3529c970905f489358a21055b65e53

dir="${RUNNER_TEMP:?}/xcodegen-$version"
mkdir -p "$dir"
curl -fsSL --retry 5 --retry-all-errors --retry-delay 5 -o "$dir/xcodegen.zip" \
  "https://github.com/yonaskolb/XcodeGen/releases/download/$version/xcodegen.zip"
echo "$sha256  $dir/xcodegen.zip" | shasum -a 256 -c - >&2
# The binary finds its SettingPresets in ../share, so the layout stays whole.
unzip -qo "$dir/xcodegen.zip" -d "$dir"
echo "$dir/xcodegen/bin" >> "${GITHUB_PATH:?}"
echo "$dir/xcodegen/bin"
