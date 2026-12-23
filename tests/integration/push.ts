// Run only against the isolated integration stack. Retry a real v57 push with
// the same mutation identity, then check the physical row was written once.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { seedUser } from './smoke-user.ts';

const db = new pg.Client({
	host: 'postgres',
	port: 5432,
	user: 'postgres',
	database: 'refinery_test'
});
const origin = 'http://app:3000';
const endpoint = origin + '/api/zero/mutate?schema=refinerytest_0&appID=refinerytest';
const clientGroupID = randomUUID();
const clientID = randomUUID();
const id = '01930000-0000-7000-8000-' + randomUUID().slice(-12);
const mutation = {
	clientID,
	id: 1,
	type: 'custom',
	timestamp: Date.now(),
	name: 'contentIdea.update',
	args: [{ id, oneLiner: 'updated' }]
};
async function push(
	token: string,
	sequence: number,
	args: unknown[] = mutation.args,
	name = mutation.name,
	expectedStatus = 200
) {
	const response = await fetch(endpoint, {
		method: 'POST',
		headers: { origin, 'content-type': 'application/json', cookie: 'auth-session=' + token },
		body: JSON.stringify({
			clientGroupID,
			requestID: randomUUID(),
			pushVersion: 1,
			timestamp: Date.now(),
			mutations: [{ ...mutation, id: sequence, args, name }]
		})
	});
	assert.equal(response.status, expectedStatus);
	return response.json();
}
async function version() {
	const result = await db.query('select xmin::text, one_liner from content_idea where id=$1', [id]);
	assert.equal(result.rows[0].one_liner, 'updated');
	return result.rows[0].xmin;
}
try {
	await db.connect();
	const { userId, token } = await seedUser(db);
	await db.query(
		"insert into content_idea (id,user_id,one_liner,content,status,tags,created_at,updated_at) values ($1,$2,'initial','','inbox','{}',now(),now())",
		[id, userId]
	);
	const first = await push(token, 1);
	assert.equal(first.userID, userId);
	assert.deepEqual(first.mutations, [{ id: { clientID, id: 1 }, result: {} }]);
	const written = await version();
	const retry = await push(token, 1);
	assert.equal(retry.mutations[0].result.error, 'alreadyProcessed');
	assert.equal(await version(), written);
	const gap = await push(token, 3);
	assert.equal(gap.kind, 'PushFailed');
	assert.equal(gap.reason, 'oooMutation');
	assert.deepEqual(gap.mutationIDs, [{ clientID, id: 3 }]);
	assert.equal(await version(), written);
	const next = await push(token, 2);
	assert.deepEqual(next.mutations, [{ id: { clientID, id: 2 }, result: {} }]);
	assert.notEqual(await version(), written);
	const second = await version();
	const rejected = await push(token, 3, [{ id, status: 'invalid' }]);
	assert.equal(rejected.mutations[0].result.error, 'app');
	const stored = await db.query(
		'select result from refinerytest_0.mutations where "clientGroupID"=$1 and "clientID"=$2 and "mutationID"=3',
		[clientGroupID, clientID]
	);
	assert.deepEqual(stored.rows[0].result, rejected.mutations[0].result);
	assert.equal((await push(token, 3)).mutations[0].result.error, 'alreadyProcessed');
	const overflow = await push(
		token,
		4,
		[{ id, impressions: 3_000_000_000 }],
		'contentArtifact.update'
	);
	assert.equal(overflow.mutations[0].result.message, 'Invalid mutation arguments');
	const conflict = await push(token, 5, [{ id, oneLiner: 'duplicate' }], 'contentIdea.create');
	assert.deepEqual(conflict.mutations[0].result, {
		error: 'app',
		message: 'Invalid or conflicting data'
	});
	assert.equal(await version(), second);
	// A serialization failure must leave the same mutation ID available for retry.
	await db.query(`
		CREATE FUNCTION fail_update() RETURNS trigger LANGUAGE plpgsql AS $$
		BEGIN RAISE serialization_failure; END $$;
		CREATE TRIGGER simulate_retry BEFORE UPDATE ON content_idea
		FOR EACH ROW EXECUTE FUNCTION fail_update();
	`);
	try {
		await push(token, 6, mutation.args, mutation.name, 500);
	} finally {
		await db.query('DROP FUNCTION fail_update() CASCADE');
	}
	assert.equal(await version(), second);
	assert.deepEqual((await push(token, 6)).mutations, [{ id: { clientID, id: 6 }, result: {} }]);
	assert.notEqual(await version(), second);
	console.log('Duplicates, gaps and rejected edits preserved the row and mutation sequence');
} finally {
	await db.end();
}
