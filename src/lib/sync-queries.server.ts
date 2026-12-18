import { handleQueryRequest } from '@rocicorp/zero/server';
import { mustGetQuery } from '@rocicorp/zero';
import { schema } from '#lib/zero/schema.js';
import { queries } from '#lib/zero/queries.js';
import type { UuidV7 } from '#lib/utils/uuid.js';
export async function resolveQueries(request: Request, userID: UuidV7) {
	const ctx = { userID };

	return handleQueryRequest({
		handler: (name, args) => {
			const query = mustGetQuery(queries, name);
			return query.fn({ args, ctx });
		},
		schema,
		request,
		userID
	});
}
