#!/usr/bin/env bash
# Install the pinned private release into the directories linked by pnpm.
set -euo pipefail
cd "$(dirname "$0")/../.."
tmp=$(mktemp -d .hirsi-XXXXXXXX)
trap 'rm -rf "$tmp"' EXIT
version=0.0.1-alpha.0
gh release download "packages-$version" --repo MikaelSiidorow/hirsi --dir "$tmp"
unset GH_TOKEN
(cd "$tmp" && sha256sum --strict -c ../scripts/hirsi/SHA256SUMS)
for name in hirsi-client hirsi-query hirsi-server hirsi-kit; do
  mkdir "$tmp/$name"
  tar -xzf "$tmp/$name-$version.tgz" --strip-components=1 -C "$tmp/$name"
done
mkdir "$tmp/ready"
mv "$tmp"/hirsi-{client,query,server,kit} "$tmp/standalone.sql" "$tmp/ready/"
rm -rf .hirsi
mv "$tmp/ready" .hirsi
node scripts/hirsi/generate.mjs
