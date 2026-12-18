import type { RequestHandler } from './$types';
import { resolveQueries } from '#lib/sync-queries.server.js';
import { requireApprovedUser } from '#lib/server/access.js';

export const POST: RequestHandler = async ({ request, locals }) => {
	const user = requireApprovedUser(locals);

	try {
		const response = await resolveQueries(request, user.id);
		return Response.json(response);
	} catch (error) {
		// Add error context for wide event logging
		locals.ctx.error = error instanceof Error ? error.message : String(error);
		locals.ctx.error_type = error instanceof Error ? error.constructor.name : typeof error;
		return Response.json({ error: 'Internal server error' }, { status: 500 });
	}
};
