// Run after pilot/prepare.sh and pnpm zero:generate. See pilot/README.md.
import assert from 'node:assert/strict';
import { nodeClient } from '../pilot/.hirsi/dist/src/node.js';
import { memoryDir } from '../pilot/.hirsi/dist/src/store/memory-level.js';
import { opfsLevel } from '../pilot/.hirsi/dist/src/store/opfs/files.js';
import { isQuery } from '@rocicorp/zero';
import { asQueryInternals } from '@rocicorp/zero/bindings';
import { runnerImport } from 'vite';
import { schema as reference } from '../src/lib/zero/zero-schema.gen.ts';
import { schema } from '../pilot/.hirsi/schema.ts';

assert.deepEqual(Object.keys(schema.tables).sort(), [
	'contentArtifact',
	'contentIdea',
	'contentSettings',
	'user'
]);
for (const name of ['session', 'connectedAccount']) assert(!Object.hasOwn(schema.tables, name));
const expected = JSON.parse(
	JSON.stringify(reference.tables, (key, value) => (key === 'customType' ? undefined : value))
);
assert.deepEqual(schema.tables, expected);
assert.deepEqual(schema.relationships, reference.relationships);
console.log('Four Drizzle tables, keys, aliases, optional fields and relationships match');
const {
	module: { createQueries }
} = await runnerImport('./pilot/queries.ts', { configFile: false });
const {
	module: { resolveQueries: hirsi }
} = await runnerImport('./pilot/queries.server.ts', { configFile: false });
const {
	module: { resolveQueries: zero }
} = await runnerImport('./src/lib/sync-queries.server.ts', { configFile: false });

const {
	module: { queries }
} = await runnerImport('./src/lib/zero/queries.ts', { configFile: false });

const userID = '01930000-0000-7000-8000-000000000001';
const id = '01930000-0000-7000-8000-000000000002';
const other = '01930000-0000-7000-8000-000000000003';
const stamp = { createdAt: 1730000000000, updatedAt: 1730000000000 };
const idea = {
	id,
	userId: userID,
	oneLiner: 'Draft',
	status: 'inbox',
	content: '',
	tags: ['café', 'é'],
	...stamp
};
const artifact = {
	id,
	userId: userID,
	ideaId: id,
	artifactType: 'thread',
	content: '',
	plannedPublishDate: null,
	status: 'draft',
	...stamp
};

const native = createQueries(userID);
function plan({ query, args }) {
	const { ast, format } = asQueryInternals(query.fn({ ctx: { userID }, args }));
	const name = query.queryName;
	const values = args === undefined ? [] : [args];
	const actual = native[name](...values);
	assert.deepEqual(actual, { name, args: values, ast, format }, name);
	return actual;
}
function read(client, request) {
	return client.read(plan(request));
}
function transform(requests) {
	return new Request('http://localhost/api/zero/get-queries', {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify(['transform', requests])
	});
}

const {
	module: { optimistic }
} = await runnerImport('./pilot/mutators.ts', { configFile: false });
const operations = Object.values(optimistic({ userID })).flatMap((group) => Object.values(group));
const handlers = Object.fromEntries(operations.map((op) => [op.mutationName, op.optimistic]));
assert.equal(operations.length, 6);
const dir = memoryDir();
const levels = opfsLevel(async () => dir);
function open() {
	return nodeClient({
		name: 'refinery-pilot',
		userID,
		schema,
		levels,
		server: 'http://localhost:4848',
		transport: {
			connect() {
				throw new Error('offline fixture');
			}
		},
		mutators: {
			seed({ tx }) {
				for (const owner of [userID, other]) {
					const key = { userId: owner, id: owner === userID ? id : other };
					tx.mutate.contentIdea.insert({ ...idea, ...key });
					tx.mutate.contentArtifact.insert({ ...artifact, ...key });
					if (owner === other)
						tx.mutate.contentSettings.insert({
							...key,
							...stamp,
							targetAudience: '',
							brandVoice: '',
							contentPillars: '',
							uniquePerspective: ''
						});
				}
			},
			...handlers
		}
	});
}

const host = open();
try {
	await host.client.loaded;
	await host.client.mutate({ name: 'seed', args: {} }).saved;
	const fields = {
		targetAudience: 'initial',
		brandVoice: '',
		contentPillars: '',
		uniquePerspective: ''
	};
	await host.client.mutate({ name: 'contentSettings.upsert', args: { id, ...fields } }).saved;
	await host.client.mutate({
		name: 'contentSettings.upsert',
		args: { id: other, ...fields, targetAudience: 'updated' }
	}).saved;
	assert.equal(read(host.client, queries.userSettings())[0].targetAudience, 'updated');
	const cases = [
		queries.allIdeas(),
		queries.inboxIdeas(),
		queries.ideaById(id),
		queries.artifactsByIdeaId(id),
		queries.artifactById(id),
		queries.userSettings(),
		queries.scheduledArtifacts(),
		queries.recentArtifactsByType('thread'),
		queries.recentIdeasWithContent(),
		queries.allArtifacts()
	];
	assert.deepEqual(
		new Set(cases.map((q) => q.query.queryName)),
		new Set(Object.keys(queries).filter((k) => isQuery(queries[k])))
	);
	assert.deepEqual(new Set(Object.keys(native)), new Set(cases.map((q) => q.query.queryName)));
	const requests = cases.map((request, index) => {
		const { name, args } = plan(request);
		return { id: String(index), name, args };
	});
	for (const owner of [userID, other]) {
		const result = await hirsi(transform(requests), owner);
		const before = await zero(transform(requests), owner);
		assert.deepEqual(JSON.parse(JSON.stringify(result)), JSON.parse(JSON.stringify(before)));
	}
	for (const name of ['session', 'connectedAccount', 'ideaById']) {
		const result = await hirsi(transform([{ id: 'denied', name, args: ['invalid'] }]), userID);
		assert.equal(result.queries[0].error, 'app');
	}
	for (const request of cases) {
		assert.deepEqual(
			read(host.client, request).map((row) => row.id),
			[id],
			request.query.queryName
		);
	}
	assert.deepEqual(read(host.client, queries.ideaById(other)), []);
	assert.deepEqual(read(host.client, queries.artifactById(other)), []);
	assert.equal(read(host.client, queries.artifactById(id))[0].plannedPublishDate, null);
	await host.client.mutate({ name: 'contentIdea.update', args: { id, oneLiner: 'Edited offline' } })
		.saved;
} finally {
	await host.close();
}

// Reuse the same in-memory files across worker lifetimes. No server ack or disk durability implied.
const reopened = open();
try {
	await reopened.client.loaded;
	const [row] = read(reopened.client, queries.ideaById(id));
	assert.equal(row.oneLiner, 'Edited offline');
	assert.deepEqual(row.tags, idea.tags);
	assert.equal(row.createdAt, stamp.createdAt);
	console.log('All ten Hirsi reads passed. Offline edit replayed after reopen.');
} finally {
	await reopened.close();
}
