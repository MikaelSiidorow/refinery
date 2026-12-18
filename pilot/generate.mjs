// Build-time only. The client imports a literal and erased types, never pg-core.
import { writeFile } from 'node:fs/promises';
import { getTableConfig } from 'drizzle-orm/pg-core';
import { runnerImport } from 'vite';
import { drizzleSchema, schemaModule } from './.hirsi/packages/kit/schema.ts';

const {
	module: { relations }
} = await runnerImport('./src/lib/server/db/schema.ts', { configFile: false });
const allowed = ['user', 'contentIdea', 'contentSettings', 'contentArtifact'];

const schema = drizzleSchema(relations, getTableConfig, { tables: allowed });
await writeFile(
	new URL('./.hirsi/schema.ts', import.meta.url),
	schemaModule(schema, '../../src/lib/server/db/schema.ts')
);
