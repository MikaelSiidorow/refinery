import { and, DrizzleQueryError, eq, sql } from 'drizzle-orm';
import { drizzleMutators, drizzlePush, MutationRejected } from 'hirsi-server';
import { DatabaseError } from 'pg';
import { db } from '#lib/server/db/index.js';
import { contentArtifact, contentIdea, contentSettings } from '#lib/server/db/schema.js';
import { generateId, type UuidV7 } from '#lib/utils.js';
import { optimistic } from './mutators.ts';

function requireOwned(rows: unknown[]) {
	if (rows.length !== 1) throw new MutationRejected('Record unavailable');
}
function timestamp(value?: number) {
	return value === undefined ? undefined : new Date(value);
}

// The push processor owns the transaction. Every write and ownership check
// uses that same transaction, including duplicate detection and error results.
function writes({ userID: userId }: { userID: UuidV7 }) {
	const ownedIdea = (id: UuidV7) => and(eq(contentIdea.id, id), eq(contentIdea.userId, userId));
	const ownedArtifact = (id: UuidV7) =>
		and(eq(contentArtifact.id, id), eq(contentArtifact.userId, userId));
	return drizzleMutators(db, optimistic({ userID: userId }), {
		contentIdea: {
			async create({ tx, args }) {
				const now = new Date();
				await tx.insert(contentIdea).values({
					...args,
					userId,
					content: '',
					tags: [],
					status: 'inbox',
					createdAt: now,
					updatedAt: now
				});
			},
			async update({ tx, args: { id, ...fields } }) {
				requireOwned(
					await tx
						.update(contentIdea)
						.set({ ...fields, updatedAt: new Date() })
						.where(ownedIdea(id))
						.returning({ id: contentIdea.id })
				);
			}
		},
		contentSettings: {
			async upsert({ tx, args: { id, ...fields } }) {
				const now = new Date();
				await tx
					.insert(contentSettings)
					.values({ ...fields, id: id ?? generateId(), userId, createdAt: now, updatedAt: now })
					.onConflictDoUpdate({
						target: contentSettings.userId,
						set: { ...fields, updatedAt: now }
					});
			}
		},
		contentArtifact: {
			async create({ tx, args }) {
				requireOwned(
					await tx
						.select({ id: contentIdea.id })
						.from(contentIdea)
						.where(ownedIdea(args.ideaId))
						.for('share')
				);
				const now = new Date();
				await tx.insert(contentArtifact).values({
					...args,
					userId,
					status: 'draft',
					plannedPublishDate: timestamp(args.plannedPublishDate),
					createdAt: now,
					updatedAt: now
				});
			},
			async update({ tx, args: { id, plannedPublishDate, publishedAt, ...fields } }) {
				requireOwned(
					await tx
						.update(contentArtifact)
						.set({
							...fields,
							plannedPublishDate: timestamp(plannedPublishDate),
							publishedAt: timestamp(publishedAt),
							updatedAt: new Date()
						})
						.where(ownedArtifact(id))
						.returning({ id: contentArtifact.id })
				);
			},
			async delete({ tx, args: id }) {
				requireOwned(
					await tx
						.delete(contentArtifact)
						.where(ownedArtifact(id))
						.returning({ id: contentArtifact.id })
				);
			}
		}
	});
}

export function sqlState(error: unknown) {
	const cause = error instanceof DrizzleQueryError ? error.cause : error;
	return cause instanceof DatabaseError ? cause.code : undefined;
}

export function push(
	request: Request,
	userID: UuidV7,
	trace: <T>(name: string, args: unknown, apply: () => Promise<T>) => Promise<T>
) {
	// The callback instance selects the existing shard independently of the request.
	const appID = process.env.HIRSI_APP_ID;
	if (!appID) throw new Error('HIRSI_APP_ID is required for sync callbacks');
	const handlePush = drizzlePush(db, sql, { appID });
	const mutate = writes({ userID });
	return handlePush(request, userID, (tx, name, args) =>
		trace(name, args, async () => {
			try {
				return await mutate(tx, name, args);
			} catch (error) {
				// Reject data and constraint errors inside the savepoint. Let transient
				// failures roll back the mutation cursor so the same write can retry.
				if (/^(22|23)/.test(sqlState(error) ?? '')) {
					throw new MutationRejected('Invalid or conflicting data');
				}
				throw error;
			}
		})
	);
}
