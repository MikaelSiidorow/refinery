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
build and parity checks. Hirsi includes vendored Zero code and the Systems
pilot images still depend on Zero for setup.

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

Use a single-user Linux host. Follow the Systems pilot instructions
(`pilots/refinery` at `23988da`) to build the two Hirsi images. Keep the
app image built above. PostgreSQL trusts local connections on port 15432.
Set `SYSTEMS` to the absolute path of that checkout. Run from Refinery.

```sh
pnpm exec playwright install --only-shell chromium
stack="$SYSTEMS/pilots/refinery"
chmod 644 "$stack/init.sql" "$stack/publish.sql"
chmod 644 pilot/push.ts scripts/smoke-user.ts
pilot() {
  docker compose -p refinery-browser-pilot -f "$stack/compose.yaml" \
    -f "$stack/hirsi.yaml" -f "$PWD/pilot/compose.yaml" "$@"
}
pilot up -d --wait
node pilot/smoke.ts
docker run --rm --network refinery-browser-pilot_default \
  -v "$PWD/pilot/push.ts:/app/pilot/push.ts:ro" \
  -v "$PWD/scripts/smoke-user.ts:/app/scripts/smoke-user.ts:ro" \
  refinery-app:pilot node pilot/push.ts
pilot down -v
```

The test owns the loopback relay on port 14859. It cuts sync while keeping
the app online, crashes Chromium in a temporary profile, reopens the edit
offline and verifies it in PostgreSQL after reconnect. It also exercises
artifact writes, settings, account isolation and a rejected stale write.
The push test checks duplicate and out-of-order delivery against PostgreSQL.
The private app instance accepts syncer callbacks with an approved session.
The web instance rejects direct browser calls. Never publish the callback
port or set HIRSI_CALLBACKS on a browser-facing service. For manual use,
change the web service's PUBLIC_SERVER port to 14858 and keep the override.

Keep this pilot on its own origin. To retire either build, pause edits,
reconcile drafts and outstanding writes in every tab with their original
account and server, then close the clients. Preserve both stores and keep
the old build available for offline tabs. A local save alone cannot prove
server acceptance. Cross-engine migration and rollback remain untested.
