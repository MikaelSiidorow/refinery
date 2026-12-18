# Deploying Refinery

The production manifests live in Systems on Olympus. The public Refinery
repository builds the migration and Drizzle Studio images. It does not roll
out the app. Follow the [maintenance plan](../pilot/maintenance.md) when
switching an existing database. Keep the existing deployment serving until
the maintenance window.

## Build and stage

1. Review the public application commit and the private Hirsi pins.
   The manual workflow in the private Hirsi repository runs the full
   build and browser suite. A build without publication is the default.
2. Stage versioned app, manager and syncer images in private GHCR.
   Verify the three digests and private pull access from the cluster.
   Retain the previous images, encryption key, PostgreSQL recovery point
   and replica storage for rollback.
3. Render the staged Systems configuration with the approved digests.
   Confirm Secrets, publication membership, slot and disk capacity before
   routing traffic. Changes to the active Flux path can start a rollout.

## Runtime boundaries

The web and callback deployments use the same app image. Both need
`DATABASE_URL` and the existing authentication and encryption configuration.
They run Drizzle migrations under a shared advisory lock before serving.
Check the migration journal and restore a backup before the switch.

- The web instance serves the public app. Set `PUBLIC_SERVER` to the
  browser-visible sync URL. Keep `HIRSI_CALLBACKS` unset.
- Only the private callback deployment sets `HIRSI_CALLBACKS=1` and
  `HIRSI_APP_ID=refinery`. Restrict access to the syncer. Both
  `/api/zero/get-queries` and `/api/zero/mutate` require an approved
  session. The paths are retained for protocol compatibility.
- The manager reads the application publication and existing shard
  metadata from PostgreSQL. Give it a dedicated slot, persistent replica
  and backup location. Keep standalone schema setup disabled.
- The syncer uses a separate CVR database, connects to the manager and
  forwards session cookies to the private callbacks. Restrict browser
  origins to the app. Preserve the existing cookie domain.

## Checks during rollout

Check the web and callback instances at `/api/version`, manager readiness
at `/ready` on port 4850, and syncer TCP readiness on 4848. Confirm private
callbacks are inaccessible through web ingress. Test an authenticated
read and watch replication lag, retained WAL, disk and errors. A TCP
connection alone does not demonstrate that subscriptions work.

Use the [disposable suite](../pilot/README.md) for write, restart and
recovery tests. It uses synthetic data and destroys its own volumes.
Never point it at production.
