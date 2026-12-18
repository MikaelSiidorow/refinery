import { Z } from 'zero-svelte';
import { mutators } from './zero/mutators';
import { schema } from './zero/schema';
import { queries } from './zero/queries';
import type { SyncOptions } from './z.svelte';

export function createSync({ userID, server, queryURL, report }: SyncOptions) {
	const z = new Z({
		userID,
		cacheURL: server,
		queryURL,
		schema,
		mutators,
		context: { userID },
		onUpdateNeeded: (reason) => report('update_needed', reason.type),
		onClientStateNotFound: () => report('client_state_not_found')
	});
	const unsubscribe = z.connection.state.subscribe((state) => {
		if (state.name === 'error') report('connection_error', state.reason);
		else if (state.name === 'disconnected' && state.reason?.includes('unexpected base cookie'))
			report('unexpected_base_cookie', state.reason);
		else if (state.name === 'connected') report('connected');
	});
	return {
		queries,
		mutators,
		q: z.q.bind(z),
		mutate: z.mutate,
		preload: z.preload.bind(z),
		close() {
			unsubscribe();
			z.close();
		}
	};
}
export type { Row } from '@rocicorp/zero';
