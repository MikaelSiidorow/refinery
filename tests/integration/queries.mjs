// Run after scripts/hirsi/prepare.sh. See tests/integration/README.md.
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { nodeClient } from 'hirsi-client/node';
import { fileLevels } from 'hirsi-client/node-store';
import { runnerImport } from 'vite';
import { schema } from '../../.hirsi/schema.ts';

const options = { configFile: false };
assert.deepEqual(Object.keys(schema.tables).sort(), [
	'contentArtifact',
	'contentIdea',
	'contentSettings',
	'user'
]);
for (const name of ['session', 'connectedAccount']) assert(!Object.hasOwn(schema.tables, name));
assert.equal(schema.tables.contentIdea.columns.tags.type, 'json');
assert.equal(schema.tables.contentIdea.columns.createdAt.type, 'number');
assert.equal(schema.tables.contentArtifact.columns.plannedPublishDate.optional, true);
const {
	module: { createQueries }
} = await runnerImport('./src/lib/sync/queries.ts', options);
const {
	module: { resolveQueries: hirsi }
} = await runnerImport('./src/lib/sync/queries.server.ts', options);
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

const queries = createQueries(userID);
function transform(requests) {
	return new Request('http://localhost/api/zero/get-queries', {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify(['transform', requests])
	});
}

const {
	module: { optimistic }
} = await runnerImport('./src/lib/sync/mutators.ts', options);
const writes = optimistic({ userID });
const operations = Object.values(writes).flatMap((group) => Object.values(group));
const handlers = Object.fromEntries(operations.map((op) => [op.mutationName, op.optimistic]));
assert.equal(operations.length, 6);
const dir = await mkdtemp(join(tmpdir(), 'refinery-queries-'));
function open() {
	return nodeClient({
		name: 'refinery-test',
		userID,
		schema,
		levels: fileLevels(dir),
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

const draft = '01930000-0000-7000-8000-000000000004';
try {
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
		await host.client.mutate(writes.contentSettings.upsert({ id, ...fields })).saved;
		await host.client.mutate(
			writes.contentSettings.upsert({ id: other, ...fields, targetAudience: 'updated' })
		).saved;
		const [settings] = host.client.read(queries.userSettings());
		assert.equal(settings.id, id);
		assert.equal(settings.targetAudience, 'updated');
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
		assert.equal(cases.length, 10);
		assert.deepEqual(new Set(Object.keys(queries)), new Set(cases.map((q) => q.name)));
		const requests = cases.map(({ name, args }, index) => ({ id: String(index), name, args }));
		for (const owner of [userID, other]) {
			const result = await hirsi(transform(requests), owner);
			assert.equal(result.userID, owner);
			assert.equal(result.queries.length, cases.length);
			for (const [index, response] of result.queries.entries()) {
				assert.equal(response.name, cases[index].name);
				assert.ok(JSON.stringify(response.ast).includes(owner));
			}
		}
		for (const name of ['session', 'connectedAccount', 'ideaById']) {
			const result = await hirsi(transform([{ id: 'denied', name, args: ['invalid'] }]), userID);
			assert.equal(result.queries[0].error, 'app');
		}
		for (const request of cases) {
			assert.deepEqual(
				host.client.read(request).map((row) => row.id),
				[id],
				request.name
			);
		}
		assert.deepEqual(host.client.read(queries.ideaById(other)), []);
		assert.deepEqual(host.client.read(queries.artifactById(other)), []);
		assert.equal(host.client.read(queries.artifactById(id))[0].plannedPublishDate, null);
		await host.client.mutate(writes.contentIdea.update({ id, oneLiner: 'Edited offline' })).saved;
		await host.client.mutate(writes.contentIdea.create({ id: draft, oneLiner: 'New idea' })).saved;
		const byId = queries.artifactById(draft);
		await host.client.mutate(
			writes.contentArtifact.create({
				id: draft,
				ideaId: draft,
				artifactType: 'thread',
				content: 'Draft'
			})
		).saved;
		assert.equal(host.client.read(byId)[0].content, 'Draft');
		await host.client.mutate(writes.contentArtifact.update({ id: draft, content: 'Revised' }))
			.saved;
		assert.equal(host.client.read(byId)[0].content, 'Revised');
		await host.client.mutate(writes.contentArtifact.delete(draft)).saved;
		assert.deepEqual(host.client.read(byId), []);
	} finally {
		await host.close();
	}

	// Reopen the persisted store without contacting a server.
	const reopened = open();
	try {
		await reopened.client.loaded;
		const [row] = reopened.client.read(queries.ideaById(id));
		assert.equal(row.oneLiner, 'Edited offline');
		assert.deepEqual(row.tags, idea.tags);
		assert.equal(row.createdAt, stamp.createdAt);
		assert.equal(reopened.client.read(queries.ideaById(draft))[0].oneLiner, 'New idea');
		assert.deepEqual(reopened.client.read(queries.artifactById(draft)), []);
		const [settings] = reopened.client.read(queries.userSettings());
		assert.equal(settings.id, id);
		assert.equal(settings.targetAudience, 'updated');
		console.log('Ten Hirsi reads and six optimistic writes passed, including offline replay.');
	} finally {
		await reopened.close();
	}
} finally {
	await rm(dir, { recursive: true, force: true });
}
