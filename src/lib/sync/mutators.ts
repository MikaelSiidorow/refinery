import { createQueries } from './queries.ts';
import { defineMutators, mutatorFor } from '../../../pilot/.hirsi/dist/src/definitions.js';
import { schema } from './schema.ts';
import type { UuidV7 } from '#lib/utils/uuid.js';
import { vUuidV7 } from '#lib/utils/validators.js';
import {
	createContentIdeaSchema,
	updateContentIdeaSchema,
	upsertContentSettingsSchema,
	createContentArtifactSchema,
	updateContentArtifactSchema,
	validator
} from '#lib/sync/inputs.js';

// These bodies run synchronously, including on replay. The authenticated server
// independently validates ownership inside the Drizzle transaction.
export function optimistic({ userID: userId }: { userID: UuidV7 }) {
	const define = mutatorFor(schema);
	const settings = createQueries(userId).userSettings().ast;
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
