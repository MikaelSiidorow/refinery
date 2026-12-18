import type { HumanReadable, MutateRequest, QueryRequest, ReadonlyJSONValue } from '@rocicorp/zero';
import type { QueryResultDetails } from 'zero-svelte';
import type { Schema } from './zero/schema';
import type { ZeroContext } from './zero/context';
import { getContext, setContext } from 'svelte';

type Input = ReadonlyJSONValue | undefined;
export type Read<
	Table extends keyof Schema['tables'],
	In extends Input,
	Out extends Input,
	Row
> = QueryRequest<Table, In, Out, Schema, Row, ZeroContext>;
export interface SyncClient {
	q<Table extends keyof Schema['tables'], In extends Input, Out extends Input, Row>(
		request: Read<Table, In, Out, Row>
	): { readonly data: HumanReadable<Row> | never[]; readonly details: QueryResultDetails };
	preload<Table extends keyof Schema['tables'], In extends Input, Out extends Input, Row>(
		request: Read<Table, In, Out, Row>
	): { cleanup(): void; complete: Promise<void> };
	mutate<Args extends Input>(request: MutateRequest<Args>): { client: Promise<unknown> };
	close(): void | Promise<void>;
}
export interface SyncOptions extends ZeroContext {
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
