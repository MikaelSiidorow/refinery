# Hirsi verification

The application uses Hirsi for browser storage, subscriptions and authenticated
reads and writes. Drizzle is the schema source. The build exposes four tables
and excludes sessions and connected accounts. The sync services speak v57.
Their configuration still uses some ZERO_ names and the existing callback
paths. The services use compatible SQLite and Litestream
forks. No external Zero package or image is needed.

## Build and test

Use Node 26 and pnpm from the root package manifest. Authenticate GitHub CLI
for read access to the private Hirsi release and Docker for the two GHCR images.

```sh
pnpm install --frozen-lockfile
bash scripts/hirsi/prepare.sh
pnpm check
pnpm lint
node tests/integration/queries.mjs
pnpm exec playwright install --with-deps --only-shell chromium
bash tests/integration/verify.sh
```

Preparation verifies the [release checksums](../../scripts/hirsi/SHA256SUMS)
before extracting the four linked packages and the disposable database fixture.
Keep the ignored `.hirsi/` directory out of commits, public logs and caches.
After changing Drizzle tables, run `node scripts/hirsi/generate.mjs`.

[Compose](compose.yaml) pins both services by digest at Hirsi revision
`93d8c86417145645fb4003866064059df4236e70`. No source checkout is required.

Use a dedicated Linux runner with Docker Compose and Buildx. The script
creates a disposable project and removes its volumes on exit. PostgreSQL
trusts local connections on port 15432. The app uses 13000, the syncer
14858 and the test relay 14859. The local image tag `refinery-app:integration` is reserved for this run.

The suite checks the build SHA, migration replay, recovery from a dump, all six writes,
offline crash recovery, account isolation and stale ownership rejection.
The replicator and syncer use separate database roles with SCRAM, an
authenticated change stream and a read-only backup mount on the syncer.
The fixture does not include an existing deployment's Zero event triggers.
It repeats browser and push checks after restarting both sync services.
Run `bash tests/integration/verify.sh --database-only` for the public database checks
without private assets. The database setup targets new fixtures only.

Use the [maintenance plan](../../docs/MIGRATION.md) for existing deployments.
