import { createQueries } from './queries.ts';
import { Client, type ReadableQuery } from '../../../pilot/.hirsi/dist/src/client.js';
import { query } from '../../../pilot/.hirsi/dist/src/query.svelte.js';
import Worker from '../../../pilot/.hirsi/dist/src/worker/client-worker.js?worker';
import { schema } from './schema.ts';
import type { SyncOptions } from '#lib/z.svelte.js';
import { optimistic } from './mutators.ts';

export function createSync({ userID, server, report }: SyncOptions) {
	const queries = createQueries(userID);
	const mutators = optimistic({ userID });
	const client = new Client({
		name: 'refinery',
		schema,
		userID,
		server,
		port: new Worker(),
		build: __APP_VERSION__,
		mutators,
		onError: (error) => {
			if (!error.retryable) report(error.code);
		},
		onUpdateNeeded: () => report('update_needed'),
		onRecoveryNeeded: () => report('recovery_needed'),
		onMutationGap: () => report('mutation_gap'),
		onPendingEditFromAnotherBuild: () => report('pending_edit'),
		onMutationRejected: (_, outcome) => report('mutation_rejected', outcome.type)
	});
	const stopConnection = client.connection.subscribe(({ state, reason }) => {
		if (state === 'needs-auth') report('needs_auth', reason);
	});
	const stopStorage = client.storage.subscribe(({ level, blocked }) => {
		if (level === 'memory' || blocked) report('storage_unavailable', level);
	});

	return {
		queries,
		mutators,
		q<T>(request: ReadableQuery<T>) {
			const current = query(() => client.view(request));
			return {
				get data() {
					return current.data ?? [];
				},
				get details() {
					const status = current.status;
					return { type: status === 'cached' ? ('unknown' as const) : status };
				}
			};
		},
		preload<T>(request: ReadableQuery<T>) {
			const view = client.view(request, { ttl: '1m' });
			const { promise, resolve } = Promise.withResolvers<void>();
			function check() {
				const status = view.snapshot().status;
				if (status === 'complete' || status === 'error') resolve();
			}
			const cleanup = view.subscribe(check);
			check();
			return { complete: promise, cleanup };
		},
		mutate(request: Parameters<Client['mutate']>[0]) {
			const write = client.mutate(request);
			// A memory-only worker cannot confirm a durable local save. In that case
			// the server acknowledgement is the first safe point to leave the editor.
			const confirmed = write.server.then((outcome) => {
				if (outcome.type !== 'applied') throw new Error(outcome.type);
			});
			return { client: Promise.race([write.saved, confirmed]) };
		},
		async close() {
			stopStorage();
			stopConnection();
			await client.close();
		}
	};
}
export type { Rows as Row } from './schema.ts';
