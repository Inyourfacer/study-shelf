#!/usr/bin/env bash
# Puts exactly the public files in a folder: build-site.sh <folder>. Anything not listed here is never published.
set -euo pipefail
cd "$(dirname "$0")"
out="${1:?Give a folder}"
mkdir -p "$out/sample"
cp index.html style.css icon.svg app.js meta.js links.js frame.js bridge.js work.js progress.js cloud.js demo.js "$out/"
cp sample/index.json sample/sample-guide.html "$out/sample/"
if [ -n "${SUPABASE_URL:-}" ] && [ -n "${SUPABASE_ANON_KEY:-}" ]; then
  printf 'window.SHELF_CONFIG = {url: "%s", key: "%s"};\n' "$SUPABASE_URL" "$SUPABASE_ANON_KEY" > "$out/config.js"
  echo "Sign-in is on."
else
  cp config.js "$out/"
  echo "::warning::SUPABASE_URL or SUPABASE_ANON_KEY isn't set, so the site shows a pretend family."
fi
