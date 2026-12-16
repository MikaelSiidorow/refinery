import type { UuidV7 } from '../../utils';
import { defineRelations } from 'drizzle-orm/relations';
import {
	boolean,
	foreignKey,
	integer,
	pgEnum,
	pgTable,
	text,
	timestamp,
	uuid,
	varchar
} from 'drizzle-orm/pg-core';
import type { Encrypted } from '../crypto';
import { ARTIFACT_TYPES } from '../../constants/artifact-types';
import { IDEA_STATUSES } from '../../constants/idea-statuses';
import { ARTIFACT_STATUSES } from '../../constants/artifact-statuses';

/**
 * Defaults must be handled by Zero Mutators. See: https://github.com/rocicorp/drizzle-zero/issues/197
 */
const timestamps = {
	createdAt: timestamp('created_at').notNull(),
	updatedAt: timestamp('updated_at').notNull()
};

export const accessStatusEnum = pgEnum('access_status', ['pending', 'approved', 'rejected']);

export const user = pgTable(
	'user',
	{
		id: uuid().primaryKey().$type<UuidV7>(),

		// GitHub profile data
		githubId: integer('github_id').unique('user_githubId_unique').notNull(),
		username: text().notNull(),
		email: text(),
		avatarUrl: text('avatar_url'),
		accessStatus: accessStatusEnum('access_status').notNull(),
		accessRequestedAt: timestamp('access_requested_at').notNull(),
		accessReviewedAt: timestamp('access_reviewed_at'),
		accessReviewedBy: uuid('access_reviewed_by').$type<UuidV7 | null>(),
		isSuperAdmin: boolean('is_super_admin').notNull(),

		...timestamps
	},
	(table) => [
		foreignKey({
			columns: [table.accessReviewedBy],
			foreignColumns: [table.id],
			name: 'user_access_reviewed_by_user_id_fk'
		}).onDelete('set null')
	]
);

export const session = pgTable('session', {
	id: varchar({ length: 64 }).primaryKey(), // SHA256 hash of token, not UUID
	userId: uuid('user_id')
		.notNull()
		.references(() => user.id)
		.$type<UuidV7>(),
	expiresAt: timestamp('expires_at', { withTimezone: true, mode: 'date' }).notNull()
});

export const connectedAccount = pgTable('connected_account', {
	id: uuid().primaryKey().$type<UuidV7>(),
	userId: uuid('user_id')
		.notNull()
		.references(() => user.id)
		.$type<UuidV7>(),
	provider: text().notNull(), // 'linkedin' | 'bluesky'
	providerAccountId: text('provider_account_id').notNull(), // their user ID on the platform
	username: text(),
	accessToken: text('access_token').$type<Encrypted>(),
	refreshToken: text('refresh_token').$type<Encrypted | null>(),
	expiresAt: timestamp('expires_at'),
	...timestamps
});

export const ideaStatusEnum = pgEnum('idea_status', IDEA_STATUSES);

export const artifactTypeEnum = pgEnum('artifact_type', ARTIFACT_TYPES);

export const artifactStatusEnum = pgEnum('artifact_status', ARTIFACT_STATUSES);

export const contentIdea = pgTable('content_idea', {
	id: uuid().primaryKey().$type<UuidV7>(),
	userId: uuid('user_id')
		.notNull()
		.references(() => user.id)
		.$type<UuidV7>(),
	oneLiner: text('one_liner').notNull(),
	status: ideaStatusEnum().notNull(),
	content: text().notNull(), // Unified working field for notes, research, and drafts
	tags: text().array().notNull(),
	...timestamps
});

export const contentSettings = pgTable('content_settings', {
	id: uuid().primaryKey().$type<UuidV7>(),
	userId: uuid('user_id')
		.notNull()
		.unique('content_settings_userId_unique')
		.references(() => user.id)
		.$type<UuidV7>(),
	targetAudience: text('target_audience').notNull(),
	brandVoice: text('brand_voice').notNull(),
	contentPillars: text('content_pillars').notNull(),
	uniquePerspective: text('unique_perspective').notNull(),
	...timestamps
});

export const contentArtifact = pgTable('content_artifact', {
	id: uuid().primaryKey().$type<UuidV7>(),
	userId: uuid('user_id')
		.notNull()
		.references(() => user.id)
		.$type<UuidV7>(),
	ideaId: uuid('idea_id')
		.notNull()
		.references(() => contentIdea.id)
		.$type<UuidV7>(),
	title: text(),
	content: text().notNull(),
	artifactType: artifactTypeEnum('artifact_type').notNull(),
	platform: text(),
	status: artifactStatusEnum().notNull(),
	plannedPublishDate: timestamp('planned_publish_date'),
	publishedAt: timestamp('published_at'),
	publishedUrl: text('published_url'),
	impressions: integer(),
	likes: integer(),
	comments: integer(),
	shares: integer(),
	notes: text(),
	importedFrom: text('imported_from'), // 'linkedin' | 'bluesky' | null
	externalId: text('external_id'), // original post ID from platform
	...timestamps
});

export const relations = defineRelations(
	{ user, connectedAccount, contentIdea, contentSettings, contentArtifact },
	(r) => ({
		connectedAccount: { user: r.one.user({ from: r.connectedAccount.userId, to: r.user.id }) },
		contentIdea: { user: r.one.user({ from: r.contentIdea.userId, to: r.user.id }) },
		contentSettings: { user: r.one.user({ from: r.contentSettings.userId, to: r.user.id }) },
		contentArtifact: {
			user: r.one.user({ from: r.contentArtifact.userId, to: r.user.id }),
			idea: r.one.contentIdea({ from: r.contentArtifact.ideaId, to: r.contentIdea.id })
		}
	})
);

export type Session = typeof session.$inferSelect;

export type User = typeof user.$inferSelect;

export type ConnectedAccount = typeof connectedAccount.$inferSelect;

export type ContentIdea = typeof contentIdea.$inferSelect;

export type ContentSettings = typeof contentSettings.$inferSelect;

export type ContentArtifact = typeof contentArtifact.$inferSelect;

// Derive enum types
export type { ArtifactType } from '../../constants/artifact-types';
export type ArtifactStatus = (typeof artifactStatusEnum.enumValues)[number];
export type IdeaStatus = (typeof ideaStatusEnum.enumValues)[number];
export type AccessStatus = (typeof accessStatusEnum.enumValues)[number];
