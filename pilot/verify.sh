#!/usr/bin/env bash
# Run only on a disposable runner. No connection to a host database.
set -euo pipefail
cd "$(dirname "$0")/.."
tmp=$(mktemp -d)
project=refinery-$(basename "$tmp" | tr -dc "a-zA-Z0-9" | tr "A-Z" "a-z")
stack() { docker compose -p "$project" -f pilot/compose.yaml "$@"; }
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
  docker run --rm --network "$network" -e DATABASE_URL=postgres://postgres@postgres:5432/refinery_pilot "$project-migrate"
}
migrate
sql refinery_pilot <pilot/fixture.sql
snapshot() {
  sql "$1" <pilot/records.sql >"$tmp/$2"
  test "$(wc -l < "$tmp/$2")" = 6
}
snapshot refinery_pilot before
migrate
pg pg_dump -U postgres -Fc refinery_pilot >"$tmp/backup"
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
if [[ ${1:-} == --database-only ]]; then exit 0; fi

server=${1:?Pass the Hirsi checkout}
rev=$(<pilot/hirsi-revision)
test "$(<pilot/.hirsi/revision)" = "$rev"
docker build --target app-runtime -t refinery-app:pilot -f Dockerfile.app .
if [[ $server == --registry ]]; then
  for component in replicator syncer; do
    image=ghcr.io/mikaelsiidorow/hirsi-$component:$rev
    docker pull "$image"
    if [[ $component == replicator ]]; then
      docker tag "$image" hirsi:standalone
    else
      docker tag "$image" hirsi-syncer:standalone
    fi
  done
else
  test "$(git -C "$server" rev-parse HEAD)" = "$rev"
  (cd "$server" && docker buildx bake -f docker/standalone.hcl --load)
fi
pg createdb -U postgres refinery_pilot_cvr
pg psql -X -U postgres -d refinery_pilot -v app=refinerypilot -v shard=0 <pilot/.hirsi/docker/standalone.sql
stack up -d --wait app web replicator
stack up -d --wait syncer
snapshot refinery_pilot after
cmp "$tmp/before" "$tmp/after"
verify() {
  docker run --rm --network "$network" --user "$(id -u):$(id -g)" \
    -v "$PWD/pilot/push.ts:/app/pilot/push.ts:ro" \
    -v "$PWD/scripts/smoke-user.ts:/app/scripts/smoke-user.ts:ro" \
    refinery-app:pilot node pilot/push.ts
  node pilot/smoke.ts
}
verify
stack stop -t 10 syncer replicator
stack up -d --wait replicator
stack up -d --wait syncer
verify
