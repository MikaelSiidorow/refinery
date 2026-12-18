import type { createSync } from '#lib/sync-client.js';
import type { UuidV7 } from './utils/uuid';
import { getContext, setContext } from 'svelte';
type SyncClient = ReturnType<typeof createSync>;
export interface SyncOptions {
	userID: UuidV7;
	server: string;
	queryURL?: string;
	report: (type: string, reason?: string) => void;
}

const zSymbol = Symbol('z');
export function set_z(z: SyncClient) {
	setContext(zSymbol, z);
	return z;
}
export function get_z() {
	return getContext<SyncClient>(zSymbol);
}
