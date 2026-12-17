// Run after pnpm zero:generate with Node 26 and an installed Hirsi checkout:
// node scripts/hirsi-pilot.mjs /path/to/hirsi
// Tested with d52261e825a35153990cadb540a2d7a173c8afc5. Keep private sources
// out of production builds until the browser and server pilot passes.
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isQuery } from '@rocicorp/zero';
import { asQueryInternals } from '@rocicorp/zero/bindings';
import { runnerImport } from 'vite';
import { schema } from '../src/lib/zero/zero-schema.gen.ts';

if (!process.argv[2]) throw new Error('Pass the path to an installed Hirsi checkout');
const src = pathToFileURL(resolve(process.argv[2], 'packages/client/src') + '/');
const { nodeClient } = await import(new URL('node.ts', src));
const { memoryDir } = await import(new URL('store/memory-level.ts', src));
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

// Like Saha, pass the app's actual named query plans to the Hirsi client.
function read(client, { query, args }) {
	const { ast, format } = asQueryInternals(query.fn({ ctx: { userID }, args }));
	return client.read({
		name: query.queryName,
		args: args === undefined ? [] : [args],
		ast,
		format
	});
}

const { opfsLevel } = await import(new URL('store/opfs/files.ts', src));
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
			'contentIdea.update'({ tx, args }) {
				tx.mutate.contentIdea.update({ ...args, updatedAt: tx.now });
			}
		}
	});
}

const host = open();
try {
	await host.client.loaded;
	await host.client.mutate({ name: 'seed', args: {} }).saved;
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
