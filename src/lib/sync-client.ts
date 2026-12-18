import { Z } from 'zero-svelte';
import { mutators } from './zero/mutators';
import { schema } from './zero/schema';
import type { SyncClient, SyncOptions } from './z.svelte';

export function createSync({ userID, server, queryURL, report }: SyncOptions): SyncClient {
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
		q: (request) => z.q(request),
		mutate: (request) => z.mutate(request),
		preload: (request) => z.preload(request),
		close() {
			unsubscribe();
			z.close();
		}
	};
}
