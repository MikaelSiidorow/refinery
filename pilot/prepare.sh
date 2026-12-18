#!/usr/bin/env bash
# Export only the pinned client and its notices. No GitHub access in the build.
set -euo pipefail
cd "$(dirname "$0")/.."
rev=d52261e825a35153990cadb540a2d7a173c8afc5
tmp=$(mktemp -d pilot/.hirsi-XXXXXXXX)
trap 'rm -rf "$tmp"' EXIT
git -C "${1:?Pass the Hirsi checkout path}" archive "$rev" packages/client/src packages/client/vendor LICENSE NOTICE | tar -xf - -C "$tmp"
printf '%s\n' "$rev" > "$tmp/revision"
rm -rf pilot/.hirsi
mv "$tmp" pilot/.hirsi
pnpm exec tsrs -p pilot/compile.json
