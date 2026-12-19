import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type pg from 'pg';

export async function seedUser(client: pg.Client) {
	const userId = randomUUID();
	const token = randomBytes(32).toString('base64url');
	const now = new Date();
	await client.query(
		`INSERT INTO "user" (id, github_id, username, access_status, access_requested_at, is_super_admin, created_at, updated_at)
	 VALUES ($1, $2, 'smoke-test', 'approved', $3, false, $3, $3)`,
		[userId, Math.floor(Math.random() * 1e9), now]
	);
	await client.query(`INSERT INTO session (id, user_id, expires_at) VALUES ($1, $2, $3)`, [
		createHash('sha256').update(token).digest('hex'),
		userId,
		new Date(now.getTime() + 60 * 60 * 1000)
	]);

	return { userId, token };
}
