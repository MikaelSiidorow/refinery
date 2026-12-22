#!/usr/bin/env bash
# Run only on a disposable runner. No connection to a host database.
set -euo pipefail
cd "$(dirname "$0")/../.."
tmp=$(mktemp -d)
project=refinery-$(basename "$tmp" | tr -dc "a-zA-Z0-9" | tr "A-Z" "a-z")
stack() { docker compose -p "$project" -f tests/integration/compose.yaml "$@"; }
pg() { stack exec -T postgres "$@"; }
sql() { pg psql -XqAt -v ON_ERROR_STOP=1 -U postgres -d "$1"; }
cleanup() {
  stack down -v -t 3
  rm -rf -- "$tmp"
}
trap cleanup EXIT
network="${project}_default"
docker build --target migrate-runtime -t "$project-migrate" -f Dockerfile.app .
trap 'cleanup; docker image rm "$project-migrate" >/dev/null' EXIT
stack up -d --wait postgres
migrate() {
  docker run --rm --network "$network" -e DATABASE_URL=postgres://postgres@postgres:5432/refinery_test "$project-migrate"
}
migrate
sql refinery_test <tests/integration/fixture.sql
snapshot() {
  sql "$1" <scripts/hirsi/records.sql >"$tmp/$2"
  test "$(wc -l < "$tmp/$2")" = 6
}
snapshot refinery_test before
migrate
pg pg_dump -U postgres -Fc refinery_test >"$tmp/backup"
pg createdb -U postgres restore_check
pg pg_restore -U postgres --exit-on-error -d restore_check <"$tmp/backup"
snapshot restore_check restored
cmp "$tmp/before" "$tmp/restored"
sql restore_check <<<"UPDATE content_idea SET content='changed'"
snapshot restore_check changed
if cmp -s "$tmp/before" "$tmp/changed"; then
  echo 'Record comparison failed to detect updated content' >&2
  exit 1
fi
echo 'Migration replay and backup restore preserved all six tables'
