# Hirsi verification

The application uses Hirsi for browser storage, subscriptions and authenticated
reads and writes. Drizzle is the schema source. The build exposes four tables
and excludes sessions and connected accounts. The sync services speak v57.
Their configuration still uses some ZERO_ names and the existing callback
paths. Hirsi includes vendored code and uses compatible SQLite and Litestream
forks. No external Zero package or image is needed.

## Build and test

Use Node 26 and pnpm from the root package manifest. Set HIRSI to the
absolute path of a private Hirsi checkout at 5a568ee26aea0b95a0c31475b0734827ac6b7b23
or use the registry instructions below. The preparation step exports the pinned app sources and
notices into the ignored pilot/.hirsi directory. Run it again after changing
the Drizzle schema. Never commit or upload this directory.

```sh
pnpm install --frozen-lockfile
bash pilot/prepare.sh "$HIRSI"
pnpm check
pnpm lint
node scripts/hirsi-pilot.mjs
pnpm exec playwright install --with-deps --only-shell chromium
bash pilot/verify.sh "$HIRSI"
```

To use released packages instead of a Hirsi checkout, sign in to GHCR
with read access to the private Hirsi packages. Substitute
`bash pilot/prepare.sh --registry` and `bash pilot/verify.sh --registry`
for the two commands taking a checkout. Both use the same commit from
[hirsi-revision](hirsi-revision). The SDK contains the TypeScript sources,
notices and bootstrap SQL. Only the manager and syncer run as services.

Use a dedicated Linux runner with Docker Compose and Buildx. The script
creates a disposable project and removes its volumes on exit. PostgreSQL
trusts local connections on port 15432. The app uses 13000, the syncer
14858 and the test relay 14859. The local image tags refinery-app:pilot,
hirsi:standalone and hirsi-syncer:standalone are reserved for this run.

The suite checks migration replay, recovery from a dump, all six writes,
offline crash recovery, account isolation and stale ownership rejection.
It repeats browser and push checks after restarting both sync services.
Run `bash pilot/verify.sh --database-only` for the public database checks
without private sources. The database setup targets new fixtures only.

Use the [maintenance plan](maintenance.md) for existing deployments.
