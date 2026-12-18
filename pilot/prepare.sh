#!/usr/bin/env bash
# Use identical inputs from a developer checkout or the private SDK package.
set -euo pipefail
cd "$(dirname "$0")/.."
rev=$(<pilot/hirsi-revision)
tmp=$(mktemp -d pilot/.hirsi-XXXXXXXX)
cleanup() {
  rm -rf "$tmp"
  if [[ -n ${sdk_container:-} ]]; then docker rm "$sdk_container" >/dev/null; fi
}
trap cleanup EXIT
files=(packages/client/src packages/client/vendor packages/kit/schema.ts packages/server/index.ts packages/server/push.ts LICENSE NOTICE docker/standalone.sql)
if [[ ${1:-} == --registry ]]; then
  image=ghcr.io/mikaelsiidorow/hirsi/sdk:$rev
  docker pull "$image"
  sdk_container=$(docker create "$image" /unused)
  docker export "$sdk_container" | tar -xf - -C "$tmp" revision "${files[@]}"
  test "$(<"$tmp/revision")" = "$rev"
else
  git -C "${1:?Pass the Hirsi checkout path or --registry}" archive "$rev" "${files[@]}" | tar -xf - -C "$tmp"
  printf '%s\n' "$rev" > "$tmp/revision"
fi
rm -rf pilot/.hirsi
mv "$tmp" pilot/.hirsi
pnpm exec tsrs -p pilot/compile.json
node pilot/generate.mjs
