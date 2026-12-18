import * as v from 'valibot';
import { asQueryInternals } from '@rocicorp/zero/bindings';
import { defineMutators, mutatorFor } from './.hirsi/dist/src/definitions.js';
import { schema, zql } from '#lib/zero/schema.js';
import type { ZeroContext } from '#lib/zero/context.js';
import { vUuidV7 } from '#lib/utils/validators.js';
import {
	createContentIdeaSchema,
	updateContentIdeaSchema,
	upsertContentSettingsSchema,
	createContentArtifactSchema,
	updateContentArtifactSchema
} from '#lib/zero/mutators.js';

function validator<S extends v.GenericSchema>(schema: S) {
	return { parse: (value: unknown) => v.parse(schema, value) };
}

// These bodies run synchronously, including on replay. The authenticated server
// independently validates ownership and executes the original Zero mutators.
export function optimistic({ userID: userId }: ZeroContext) {
	const define = mutatorFor(schema);
	const settings = asQueryInternals(zql.contentSettings.where('userId', userId)).ast;
	return defineMutators({
		contentIdea: {
			create: define(validator(createContentIdeaSchema), ({ tx, args }) => {
				tx.mutate.contentIdea.insert({
					...args,
					userId,
					status: 'inbox',
					content: '',
					tags: [],
					createdAt: tx.now,
					updatedAt: tx.now
				});
			}),
			update: define(validator(updateContentIdeaSchema), ({ tx, args }) => {
				tx.mutate.contentIdea.update({ ...args, updatedAt: tx.now });
			})
		},
		contentSettings: {
			upsert: define(validator(upsertContentSettingsSchema), ({ tx, args: { id, ...fields } }) => {
				const [existing] = tx.run(settings) as { id: typeof id }[];
				const key = existing?.id ?? id;
				if (!key) throw new Error('Missing settings ID');
				if (existing) tx.mutate.contentSettings.update({ id: key, ...fields, updatedAt: tx.now });
				else
					tx.mutate.contentSettings.insert({
						id: key,
						userId,
						...fields,
						createdAt: tx.now,
						updatedAt: tx.now
					});
			})
		},
		contentArtifact: {
			create: define(validator(createContentArtifactSchema), ({ tx, args }) => {
				tx.mutate.contentArtifact.insert({
					...args,
					userId,
					title: args.title ?? null,
					platform: args.platform ?? null,
					plannedPublishDate: args.plannedPublishDate ?? null,
					status: 'draft',
					publishedAt: null,
					publishedUrl: null,
					impressions: null,
					likes: null,
					comments: null,
					shares: null,
					notes: null,
					importedFrom: null,
					externalId: null,
					createdAt: tx.now,
					updatedAt: tx.now
				});
			}),
			update: define(validator(updateContentArtifactSchema), ({ tx, args }) => {
				tx.mutate.contentArtifact.update({ ...args, updatedAt: tx.now });
			}),
			delete: define(validator(vUuidV7()), ({ tx, args: id }) => {
				tx.mutate.contentArtifact.delete({ id });
			})
		}
	});
}
