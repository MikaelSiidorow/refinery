#!/usr/bin/env bash
# Export the pinned Hirsi sources and notices. No GitHub access in the build.
set -euo pipefail
cd "$(dirname "$0")/.."
rev=52aee2a3f89bdf954e8e393acd2fd92f9bbaa74a
tmp=$(mktemp -d pilot/.hirsi-XXXXXXXX)
trap 'rm -rf "$tmp"' EXIT
git -C "${1:?Pass the Hirsi checkout path}" archive "$rev" packages/client/src packages/client/vendor packages/kit/schema.ts packages/server/index.ts packages/server/push.ts LICENSE NOTICE | tar -xf - -C "$tmp"
printf '%s\n' "$rev" > "$tmp/revision"
rm -rf pilot/.hirsi
mv "$tmp" pilot/.hirsi
pnpm exec tsrs -p pilot/compile.json
node pilot/generate.mjs
