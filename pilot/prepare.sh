#!/usr/bin/env bash
# Export only the package entry points used by Refinery from the pinned revision.
set -euo pipefail
cd "$(dirname "$0")/.."
rev=$(<pilot/hirsi-revision)
[[ $rev =~ ^[0-9a-f]{40}$ ]]
tmp=$(mktemp -d pilot/.hirsi-XXXXXXXX)
trap 'rm -rf "$tmp"' EXIT
files=(packages/client/src packages/client/vendor packages/query/index.ts packages/kit/schema.ts packages/server/index.ts packages/server/push.ts LICENSE NOTICE docker/standalone.sql)
if [[ ${1:-} == --github ]]; then
  gh api "repos/MikaelSiidorow/hirsi/tarball/$rev" |
    tar -xzf - -C "$tmp" --strip-components=1 --wildcards "${files[@]/#/*\/}"
  unset GH_TOKEN
else
  git -C "${1:?Pass the Hirsi checkout path or --github}" archive "$rev" "${files[@]}" | tar -xf - -C "$tmp"
fi
printf '%s\n' "$rev" > "$tmp/revision"
rm -rf pilot/.hirsi
mv "$tmp" pilot/.hirsi
pnpm exec tsrs -p pilot/compile.json
node pilot/generate.mjs
