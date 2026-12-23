# Refinery maintenance window

Refinery has no existing browser installations to migrate. Schedule downtime
and switch once, with one writer at a time. No browser queue transfer,
old-tab coordination or parallel serving is needed. The acceptance criterion
is unchanged PostgreSQL application data. The disposable setup in
[integration test setup](../tests/integration/README.md) is only for a new disposable database.

## Prepare before scheduling downtime

- Follow the [release steps](DEPLOY.md) for the private shared
  replicator and syncer and the separately versioned Refinery app. Test the
  app against that exact Hirsi release. Record immutable digests and
  verify cluster pull access. Keep the existing app and
  Zero digests, configuration, replica volume and upstream slot for rollback.
- Check the Systems manifests and actual deployment on Olympus. The
  application database is host PostgreSQL behind `refinery-db`. Verify the
  app and Zero upstream point to the same database. Record the PostgreSQL
  version, migration journal, publications, event triggers, grants, slots,
  available disk and WAL retention. Confirm the existing `refinery_0`
  clients and mutations tables and `_refinery_metadata_0` publication.
  Resolve any mismatch before switching. Rehearse on an isolated restored
  copy with outbound integrations disabled. Keep the original grants and
  DDL triggers. Verify startup and restart with the intended database
  roles, then exercise approved views, ownership isolation and write retries.
- Prepare private callbacks and a separate browser-facing app from the same
  image. Only the private instance gets `HIRSI_CALLBACKS=1` and
  `HIRSI_APP_ID=refinery`. Restrict access to the syncer, keep session
  approval and cookie forwarding, and allow only the production app origin.
  Keep the existing public sync hostname, routing it to Hirsi at cutover.
  Both app instances run migrations at startup. Verify an empty pending
  migration list against the restored database before starting either.

## Stop writes and prove recovery

1. Pause release automation and GitOps reconciliation for this rollout.
   Put both public endpoints into maintenance, stop background writers and
   scale down `refinery-app` and `refinery-zero`. Check for active writers.
   Keep the host database running. Record a recovery point and confirm the
   Olympus restic backup of roles and databases is available.
2. Take a fresh full database dump on a protected host using matching
   PostgreSQL tools. Use libpq services with credentials supplied by the
   host. Set `SOURCE_SERVICE` to the stopped application's database and
   `RESTORE_SERVICE` to a new empty database on an isolated server with
   matching roles and extensions. Use a restore administrator who can
   restore event triggers and ownership. Check both identities first.
   Run the commands from the Refinery checkout. Keep
   `BACKUP_ROOT` on encrypted storage outside the checkout. Retain the dump
   and checksum off-host. Never attach backups or manifests to CI logs.

```bash
set -euo pipefail
umask 077
backup=$(mktemp -d "${BACKUP_ROOT:?}/refinery.XXXXXXXX")
snapshot() {
  PGSERVICE="$1" psql -XqAt -f scripts/hirsi/records.sql > "$2"
  test "$(wc -l < "$2")" -eq 6
}
snapshot "${SOURCE_SERVICE:?}" "$backup/before"
PGSERVICE="$SOURCE_SERVICE" pg_dump -Fc -f "$backup/refinery.dump"
(cd "$backup" && sha256sum refinery.dump > SHA256SUMS && sha256sum -c SHA256SUMS)
pg_restore --exit-on-error --dbname="service=${RESTORE_SERVICE:?}" "$backup/refinery.dump"
snapshot "$RESTORE_SERVICE" "$backup/restored"
cmp "$backup/before" "$backup/restored"
```

3. Stop on any error or mismatch. The read-only snapshot compares counts and
   SHA-256 digests of all columns in users, sessions, connected accounts,
   ideas, settings and artifacts. Check the restored migration journal,
   grants and shard metadata separately. A database dump does not contain
   replication slots, Kubernetes secrets or the app encryption key. Preserve
   those independently. Do not start a live change without a tested restore.

## Switch and verify while traffic stays closed

1. Reuse the database, application ID `refinery`, shard 0 and its existing
   metadata. Never run `standalone.sql`, the test publication reset, a
   schema push or a database reset against this database. Use an audited
   publication limited to `user`, `content_idea`, `content_settings` and
   `content_artifact` with the schema's allowed columns. Exclude sessions
   and connected accounts. Retain Zero's original publications.
2. Use a new Hirsi replication slot, replica volume, backup location and
   CVR database. Keep automatic Zero setup off. Confirm the replicator sees
   the intended application and metadata publications and reaches readiness.
   Start the private callback instance, syncer and web instance. Verify
   the syncer uses the private query and mutate URLs. Watch replication lag,
   errors, disk and retained WAL from both slots.
3. Before any login or test write, run the following in the same shell.

```bash
snapshot "$SOURCE_SERVICE" "$backup/after"
cmp "$backup/before" "$backup/after"
```

4. Check the web instance's `/api/version` against the release SHA and
   confirm direct callback requests return 404 via a private port forward.
   Only reopen traffic after the comparison and health checks pass.
   Immediately verify approved read-only views and sync through both public
   TLS origins. Restore maintenance on failure. Keep rollback resources
   through acceptance and monitor WAL growth on both slots.

## Roll back

Keep maintenance active, stop Hirsi and both new app instances, then
restore the previous deployment digests, configuration, routing and replica
volume. Verify Zero still has a usable slot and can catch up from the
unchanged upstream. Check the same manifest before reopening. Account for
session changes from login or renewal as well as accepted edits. If records
still differ, preserve the current database, investigate and recover to a separate
database from the verified backup or point-in-time recovery. Reconcile any
writes accepted since the backup before redirecting traffic. Never overwrite
the source with an earlier dump.
