import { mustGetMutator } from '@rocicorp/zero';
import { handleMutateRequest } from '@rocicorp/zero/server';
import { dbProvider } from './zero/db-provider.server';
import { mutators } from './zero/mutators';
import type { UuidV7 } from './utils/uuid';

export async function push(
	request: Request,
	userID: UuidV7,
	trace: <T>(name: string, args: unknown, apply: () => Promise<T>) => Promise<T>
) {
	const result = await handleMutateRequest({
		dbProvider,
		handler: (transact) =>
			transact((tx, name, args) =>
				trace(name, args, () => mustGetMutator(mutators, name).fn({ tx, ctx: { userID }, args }))
			),
		request,
		userID
	});
	return Response.json(result);
}
