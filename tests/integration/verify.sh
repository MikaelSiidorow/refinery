#!/usr/bin/env bash
# Run only on a disposable runner. No connection to a host database.
set -euo pipefail
cd "$(dirname "$0")/../.."
tmp=$(mktemp -d)
project=refinery-$(basename "$tmp" | tr -dc "a-zA-Z0-9" | tr "A-Z" "a-z")
export TEST_PG_PASSWORD TEST_STREAM_SECRET
TEST_PG_PASSWORD=$(node -p 'crypto.randomUUID()')
TEST_STREAM_SECRET=$(node -p 'crypto.randomUUID()')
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
if [[ ${1:-} == --database-only ]]; then exit 0; fi

test -f .hirsi/standalone.sql
revision=${GITHUB_SHA:-$(git rev-parse HEAD)}
docker build --target app-runtime -t refinery-app:integration -f Dockerfile.app \
  --build-arg GITHUB_SHA="$revision" --build-arg GITHUB_REF_NAME="${GITHUB_REF_NAME:-local}" .
pg psql -X -U postgres -d refinery_test -v app=refinerytest -v shard=0 <.hirsi/standalone.sql
# Exercise the deployed services' restricted roles and SCRAM authentication.
sql refinery_test <<'SQL'
\getenv pass TEST_PG_PASSWORD
CREATE ROLE replicator LOGIN REPLICATION PASSWORD :'pass';
GRANT CREATE ON DATABASE refinery_test TO replicator;
GRANT USAGE ON SCHEMA refinerytest_0 TO replicator;
GRANT SELECT ON "user", content_idea, content_settings, content_artifact,
  refinerytest_0.clients, refinerytest_0.mutations TO replicator;
GRANT EXECUTE ON FUNCTION pg_logical_emit_message(boolean, text, text, boolean),
  pg_logical_emit_message(boolean, text, bytea, boolean) TO replicator;
CREATE ROLE cvr LOGIN PASSWORD :'pass';
CREATE DATABASE refinery_test_cvr OWNER cvr;
SQL
pg sh -ec 'sed -i "1i host all replicator,cvr all scram-sha-256" "$PGDATA/pg_hba.conf"'
sql refinery_test <<<"SELECT pg_reload_conf()"
stack up -d --wait app web replicator
node -e 'const r = await fetch("http://127.0.0.1:13000/api/version");
  if ((await r.json()).buildSha !== process.argv[1]) throw Error("Wrong app revision")' "$revision"
stack up -d --wait syncer
snapshot refinery_test after
cmp "$tmp/before" "$tmp/after"
# Run with the image's non-root user even when the checkout has a private umask.
mkdir "$tmp/probes"
install -m 0644 tests/integration/{push,smoke-user}.ts "$tmp/probes/"
chmod 0755 "$tmp/probes"
verify() {
  docker run --rm --network "$network" -v "$tmp/probes:/app/tests/integration:ro" \
    refinery-app:integration node tests/integration/push.ts
  node tests/integration/smoke.ts
}
verify
stack stop -t 10 syncer replicator
stack up -d --wait replicator
stack up -d --wait syncer
verify
