# Deploying Refinery

The production manifests live in Systems on Olympus. The public Refinery
repository builds migration and Drizzle Studio images on main and the private
app on manual dispatch. It does not roll
out the app. Follow the [maintenance plan](MIGRATION.md) when
switching an existing database. Keep the existing deployment serving until
the maintenance window.

## Build and stage

1. Use the private replicator and syncer digests in [Compose](../tests/integration/compose.yaml). Confirm the Systems overlay pins the same pair.
2. Restrict Refinery's `app-release` environment to main with reviewer
   approval. Set environment variable `HIRSI_PACKAGES_USER` and secret
   `HIRSI_PACKAGES_READ` for a dedicated account with read-only access to
   both images. Set a separate environment secret `HIRSI_SOURCE_READ` to a
   fine-grained token limited to Hirsi contents (read only) for private release downloads.
   Keep these credentials out of pull requests. Confirm the
   existing `refinery/app` package is private and grants Refinery Actions
   write access. The workflow refuses a public package or reused tag.
3. Run **Verify and release Refinery** on main. It verifies without pushing
   by default. Select publish to push the tested app after the full suite
   passes. The public log suppresses private build output. Reproduce
   failures on a trusted runner using the [integration test commands](../tests/integration/README.md).
   Record the app digest and verify cluster pull access to all three images.
   Test the active app and Zero tags and rollback digests with the current
   deployment credentials before scheduling downtime.
   Retain the previous images, encryption key, PostgreSQL recovery point
   and replica storage for rollback.
4. Render the staged Systems configuration with the approved digests.
   Confirm Secrets, publication membership, slot and disk capacity before
   routing traffic. Changes to the active Flux path can start a rollout.

## Runtime boundaries

The web and callback deployments use the same app image and need
`DATABASE_URL`. Keep OAuth credentials and the encryption key on the web
deployment. Callbacks validate the session against PostgreSQL.
They run Drizzle migrations under a shared advisory lock before serving.
Check the migration journal and restore a backup before the switch.

- The web instance serves the public app. Set `PUBLIC_SERVER` to the
  browser-visible sync URL. Keep `HIRSI_CALLBACKS` unset.
- Only the private callback deployment sets `HIRSI_CALLBACKS=1` and
  `HIRSI_APP_ID=refinery`. Restrict access to the syncer. Both
  `/api/zero/get-queries` and `/api/zero/mutate` require an approved
  session. The paths are retained for protocol compatibility.
- The replicator reads the application publication and existing shard
  metadata from PostgreSQL. Give it a dedicated slot, persistent replica
  and backup location. Keep standalone schema setup disabled.
- The syncer uses a separate CVR database, connects to the replicator and
  forwards session cookies to the private callbacks. Restrict browser
  origins to the app. Preserve the existing cookie domain.

## Checks during rollout

Check the web and callback instances at `/api/version`, replicator readiness
at `/ready` on port 4850, and syncer TCP readiness on 4848. Confirm private
callbacks are inaccessible through web ingress. Test an authenticated
read and watch replication lag, retained WAL, disk and errors. A TCP
connection alone does not demonstrate that subscriptions work.

Use the [disposable suite](../tests/integration/README.md) for write, restart and
recovery tests. It uses synthetic data and destroys its own volumes.
Never point it at production.
