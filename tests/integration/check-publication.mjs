import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { getTableConfig } from 'drizzle-orm/pg-core';
import { runnerImport } from 'vite';
import { allowed } from '../../scripts/hirsi/tables.mjs';

const {
	module: { relations }
} = await runnerImport('./src/lib/server/db/schema.ts', { configFile: false });
const tables = allowed.map((key) => getTableConfig(relations[key].table).name);
assert.deepEqual(tables.toSorted(), [
	'content_artifact',
	'content_idea',
	'content_settings',
	'user'
]);
const fixture = await readFile(new URL('./fixture.sql', import.meta.url), 'utf8');
const publication = fixture.match(/CREATE PUBLICATION refinery_test_sync FOR TABLE ([^;]+);/);
assert.ok(publication);
assert.deepEqual(
	publication[1]
		.split(',')
		.map((table) => table.trim().replaceAll('"', ''))
		.sort(),
	tables.map((name) => 'public.' + name).sort()
);
