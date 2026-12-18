import { mustGetMutator } from '@rocicorp/zero';
import type { TransactFnCallback } from '@rocicorp/zero/server';
import type { dbProvider } from './zero/db-provider.server';
import { mutators } from './zero/mutators';
import type { ZeroContext } from './zero/context';

export function writes(ctx: ZeroContext): TransactFnCallback<typeof dbProvider> {
	return (tx, name, args) => mustGetMutator(mutators, name).fn({ tx, ctx, args });
}
