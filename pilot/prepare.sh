#!/usr/bin/env bash
# Export the pinned Hirsi sources and notices. No GitHub access in the build.
set -euo pipefail
cd "$(dirname "$0")/.."
rev=8d6dd93666d5731736c570b445e2d4e6392c714a
tmp=$(mktemp -d pilot/.hirsi-XXXXXXXX)
trap 'rm -rf "$tmp"' EXIT
git -C "${1:?Pass the Hirsi checkout path}" archive "$rev" packages/client/src packages/client/vendor packages/kit/schema.ts packages/server/index.ts LICENSE NOTICE | tar -xf - -C "$tmp"
printf '%s\n' "$rev" > "$tmp/revision"
rm -rf pilot/.hirsi
mv "$tmp" pilot/.hirsi
pnpm exec tsrs -p pilot/compile.json
node pilot/generate.mjs
