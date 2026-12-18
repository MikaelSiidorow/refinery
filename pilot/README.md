# Hirsi sync pilot

The default build uses Zero. Setting `REFINERY_SYNC=hirsi` at build time
selects Hirsi for Svelte views, browser storage, queued writes and the
authenticated query handler. Hirsi Kit derives the browser schema from
the four allowed Drizzle tables. The server validates the same Valibot
inputs and performs all six writes through Hirsi's Drizzle push processor.
The pilot uses the existing `refinerypilot_0` shard and v57 endpoints.
There is no runtime switch or conversion of pending edits between engines.

## Build

Use Node 26 and the repository's pnpm version. Set `HIRSI` to an absolute
path to a Hirsi checkout containing the commit in [prepare.sh](prepare.sh).
The script exports the pinned sources and notices, compiles the client
and generates a schema in the ignored `pilot/.hirsi` directory. The
typecheck compares row types with drizzle-zero. The parity script checks
columns, relationships and all ten local and server query plans. The
build checks both bundles for direct Zero dependencies and the browser
bundle for server-only dependencies. Zero remains installed for the default
build and parity checks. Hirsi includes vendored Zero code. The standalone
manager and syncer use the compatible SQLite and Litestream forks.

```sh
pnpm install --frozen-lockfile
pnpm zero:generate
pnpm exec svelte-kit sync
bash pilot/prepare.sh "$HIRSI"
(cd pilot && ../node_modules/.bin/rsvelte typecheck)
node scripts/hirsi-pilot.mjs
docker build --target app-runtime --build-arg REFINERY_SYNC=hirsi \
  -t refinery-app:pilot -f Dockerfile.app .
```

## Test with disposable data

Use a single-user Linux host. PostgreSQL trusts local connections on port 15432. Set `SYSTEMS` to the Systems checkout containing `pilots/refinery`
at `23988da`. Keep the app image built above. Build the two standalone
server images from a separate export of Hirsi. Run from Refinery.

Only run this setup on a fresh, disposable, fixed-schema pilot. The SQL
creates shard metadata once. Existing shards must retain their metadata.
Use the restart commands below to reuse the pilot.

```sh
set -e
server=$(mktemp -d)
git -C "$HIRSI" archive 5a568ee26aea0b95a0c31475b0734827ac6b7b23 | tar xf - -C "$server"
(cd "$server" && docker buildx bake -f docker/standalone.hcl --load)
pnpm exec playwright install --only-shell chromium
stack="$SYSTEMS/pilots/refinery"
chmod 644 "$stack/init.sql" "$stack/publish.sql"
chmod 644 pilot/push.ts scripts/smoke-user.ts
pilot() {
  docker compose -p refinery-browser-pilot -f "$stack/compose.yaml" \
    -f "$stack/hirsi.yaml" -f "$PWD/pilot/compose.yaml" "$@"
}
verify_pilot() {
  docker run --rm --network refinery-browser-pilot_default \
    -v "$PWD/pilot/push.ts:/app/pilot/push.ts:ro" \
    -v "$PWD/scripts/smoke-user.ts:/app/scripts/smoke-user.ts:ro" \
    refinery-app:pilot node pilot/push.ts
  node pilot/smoke.ts
}
pilot up -d --wait app
pilot run --rm -T --no-deps publish
pilot exec -T postgres psql -U postgres -d refinery_pilot -X -v app=refinerypilot \
  -v shard=0 < "$server/docker/standalone.sql"
pilot up --no-deps -d --wait rm web
pilot up --no-deps -d --wait syncer
verify_pilot

# Restart against the same data without running setup again.
pilot stop -t 10 syncer rm
pilot up --no-deps -d --wait rm
pilot up --no-deps -d --wait syncer
verify_pilot
pilot down -v
rm -rf -- "$server"
```

The test owns the loopback relay on port 14859. It pauses the editor timer,
freezes a tab with an unsaved draft, then resumes it with sync disconnected.
After the local save, it crashes Chromium, reopens the edit offline and
checks PostgreSQL and a fresh client after reconnect. It also exercises
artifact writes, settings, account isolation and a rejected stale write.
The push test checks duplicate and out-of-order delivery against PostgreSQL.
The private app instance accepts syncer callbacks with an approved session.
The web instance rejects direct browser calls. Never publish the callback
port or set HIRSI_CALLBACKS on a browser-facing service. For manual use,
change the web service's PUBLIC_SERVER port to 14858 and keep the override.

## Handoff still required

Keep this pilot on its own origin. Before switching engines in either
direction, test that a frozen tab inside the autosave delay and an offline
write in another tab each block the switch. An empty queue cannot account
for a draft held in memory. A local save cannot prove server acceptance.

Every writer must stop accepting edits, flush its drafts and reconcile
each original mutation ID with the originating engine and approved user.
A missing tab, an unknown outcome or a rejected draft must block the switch
until resolved. Verify one committed effect in PostgreSQL and a fresh
client before closing the original clients. Preserve both stores and the
old build for offline tabs. The pilot has no cross-engine switch yet.
