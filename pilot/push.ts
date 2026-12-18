// Run only against the isolated Systems pilot. Retry a real v57 push with
// the same mutation identity, then check the physical row was written once.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { seedUser } from '../scripts/smoke-user.ts';

const db = new pg.Client({
	host: 'postgres',
	port: 5432,
	user: 'postgres',
	database: 'refinery_pilot'
});
const origin = 'http://app:3000';
const endpoint = origin + '/api/zero/mutate?schema=refinerypilot_0&appID=refinerypilot';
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
async function push(token: string, sequence: number, args: unknown[] = mutation.args) {
	const response = await fetch(endpoint, {
		method: 'POST',
		headers: { origin, 'content-type': 'application/json', cookie: 'auth-session=' + token },
		body: JSON.stringify({
			clientGroupID,
			requestID: randomUUID(),
			pushVersion: 1,
			timestamp: Date.now(),
			mutations: [{ ...mutation, id: sequence, args }]
		})
	});
	assert.equal(response.status, 200);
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
		'select result from refinerypilot_0.mutations where "clientGroupID"=$1 and "clientID"=$2 and "mutationID"=3',
		[clientGroupID, clientID]
	);
	assert.deepEqual(stored.rows[0].result, rejected.mutations[0].result);
	assert.equal((await push(token, 3)).mutations[0].result.error, 'alreadyProcessed');
	assert.equal(await version(), second);
	console.log('Duplicates, gaps and rejected edits preserved the row and mutation sequence');
} finally {
	await db.end();
}
