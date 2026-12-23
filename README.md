# Refinery

Refinery is a local-first content bank built with SvelteKit, PostgreSQL, Drizzle and Hirsi.

## Development

Use Node 26 and pnpm as pinned in `package.json`. Building the app requires
read access to the private Hirsi release. Follow the [setup and test guide](tests/integration/README.md)
to prepare the pinned packages. Keep them out of public commits, caches and releases.

```sh
pnpm install --frozen-lockfile
bash scripts/hirsi/prepare.sh
pnpm check
pnpm lint
pnpm dev
```

For local development, set `PUBLIC_SERVER` to the syncer URL and configure
its private callback instance as described in [deployment](docs/DEPLOY.md).
Public checkouts can run `bash tests/integration/verify.sh --database-only` without Hirsi.

## Release discipline

Every PR must increase the root package version. Public CI checks the public
source, builds migration and Drizzle Studio images, and tests PostgreSQL
recovery. The manual Refinery workflow checks the complete app against
released Hirsi services and publishes the app only on explicit request.
Merging this repository does not change the live app. See the
[maintenance plan](docs/MIGRATION.md) for the switch and rollback.

## Client Compatibility Policy

`src/lib/version-policy.ts` is the source of truth for client compatibility:

- `appVersion` is injected from `package.json`
- `minSupportedVersion` is the oldest client version allowed to keep running
- `/api/version` and response headers expose the active policy to browsers and operators

Client behavior is intentionally split:

- If a newer version exists but the current client is still supported, the app shows a soft refresh prompt.
- If the current client is below `minSupportedVersion`, the app blocks interaction and requires a refresh.

A Hirsi update or recovery request displays a warning and keeps the editor mounted.

## Schema Changes

When a PR changes `drizzle/*/migration.sql`, the generated migration ships inside the `refinery-app` image and runs during startup of the new app Pods.

Deploy-time migrations must stay forward-compatible with both the old and new app versions. Treat them as expand-safe changes only.

Destructive contract cleanup is a separate delayed/manual operation. If that later cleanup would break older clients, raise `minSupportedVersion` in `src/lib/version-policy.ts` before running it.

Typical flow:

1. Bump `package.json` version.
2. Update schema and generate migration files.
3. Run `node scripts/hirsi/generate.mjs` to refresh the ignored `.hirsi/schema.ts`. For new synced tables, update the allowlist in `scripts/hirsi/tables.mjs`, the integration fixture and publication check, and the Systems publication.
4. The standalone replicator assumes a fixed schema. Rehearse a fresh replica and coordinate the client release before changing synced tables. Drain writers before running those migrations.
5. If a later cleanup will invalidate older clients, stage that cleanup separately and raise `minSupportedVersion` first.

Contract cleanups should be rare and delayed. Expand first, ship code that no longer depends on the old schema, wait for clients to refresh, then run the destructive migration as a separate operation.
