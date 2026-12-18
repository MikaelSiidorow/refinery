import { queryHandler } from '../../../pilot/.hirsi/dist/src/server.js';
import { createQueries } from './queries.ts';
import { schema } from './schema.ts';
import type { UuidV7 } from '#lib/utils/uuid.js';

export async function resolveQueries(request: Request, userID: UuidV7) {
	return queryHandler(schema, createQueries(userID))(await request.json(), userID);
}
