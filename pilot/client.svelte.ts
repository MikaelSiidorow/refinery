import { asQueryInternals } from '@rocicorp/zero/bindings';
import type { HumanReadable, ReadonlyJSONValue } from '@rocicorp/zero';
import { Client, type NamedQuery, type ReadableQuery } from './.hirsi/dist/src/client.js';
import { query } from './.hirsi/dist/src/query.svelte.js';
import Worker from './.hirsi/dist/src/worker/client-worker.js?worker';
import { schema, type Schema } from '#lib/zero/schema.js';
import type { Read, SyncClient, SyncOptions } from '#lib/z.svelte.js';
import { optimistic } from './mutators.ts';

type Input = ReadonlyJSONValue | undefined;
export function createSync({ userID, server, report }: SyncOptions): SyncClient {
	const client = new Client({
		name: 'refinery',
		schema,
		userID,
		server,
		port: new Worker(),
		build: __APP_VERSION__,
		mutators: optimistic({ userID }),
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

	// Only the name and arguments go over the wire. The local view uses
	// exactly the same per-user plan as the authenticated query handler.
	function read<Table extends keyof Schema['tables'], In extends Input, Out extends Input, Row>({
		query,
		args
	}: Read<Table, In, Out, Row>): ReadableQuery<HumanReadable<Row>> {
		const { ast, format } = asQueryInternals(query.fn({ args, ctx: { userID } }));
		return {
			name: query.queryName,
			args: args === undefined ? [] : [structuredClone(args) as NamedQuery['args'][number]],
			ast,
			format
		};
	}

	return {
		q(request) {
			const current = query(() => client.view(read(request)));
			return {
				get data() {
					return current.data ?? [];
				},
				get details() {
					const status = current.status;
					return { type: status === 'cached' ? 'unknown' : status };
				}
			};
		},
		preload(request) {
			const view = client.view(read(request), { ttl: '1m' });
			const { promise, resolve } = Promise.withResolvers<void>();
			function check() {
				const status = view.snapshot().status;
				if (status === 'complete' || status === 'error') resolve();
			}
			const cleanup = view.subscribe(check);
			check();
			return { complete: promise, cleanup };
		},
		mutate({ mutator, args }) {
			const write = client.mutate({
				name: mutator.mutatorName,
				args: args as NamedQuery['args'][number]
			});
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
