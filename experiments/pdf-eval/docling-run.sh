#!/usr/bin/env bash
# Produce Docling outputs for more papers: ./docling-run.sh S-0001 S-0004 ...
# Slow (about 5 minutes per paper on CPU), so it is never started by run.mjs. PDFs are read from
# /tmp/oxide-pdfs (see export-pdfs.mjs). Outputs land in docling-out/ (<id>.json, .md, .headings.txt and a
# merged summary.json with the seconds); `node run.mjs docling` then picks them up.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
out="$here/docling-out"
mkdir -p "$out"
tmp="$(mktemp -d "$here/.docling-run.XXXXXX")"
# shellcheck disable=SC1091
source "$HOME/.cache/docling-test/env/bin/activate"
python -I "$HOME/.cache/docling-run/run.py" "$tmp" "$@"
# run.py rewrites summary.json on every call: merge it instead of losing earlier timings
node -e '
  const fs = require("fs"), p = process.argv[1], t = process.argv[2];
  const old = fs.existsSync(p + "/summary.json") ? JSON.parse(fs.readFileSync(p + "/summary.json")) : {};
  Object.assign(old, JSON.parse(fs.readFileSync(t + "/summary.json")));
  fs.writeFileSync(p + "/summary.json", JSON.stringify(old, null, 1));
' "$out" "$tmp"
rm "$tmp/summary.json"
mv "$tmp"/* "$out"/
rmdir "$tmp"
