import { defineQueries, defineQuery } from 'hirsi-query';
import * as v from 'valibot';
import { zql } from './schema.ts';
import { vUuidV7 } from '#lib/utils/validators.js';
import { ARTIFACT_TYPES } from '#lib/constants/artifact-types.js';

import { validator } from '#lib/sync/inputs.js';
import type { UuidV7 } from '#lib/utils/uuid.js';
export function createQueries(userID: UuidV7) {
	return defineQueries({
		/** All content ideas for a user */
		allIdeas: defineQuery(() => {
			return zql.contentIdea.where('userId', userID).orderBy('createdAt', 'desc').all();
		}),
		/** Inbox ideas for quick capture */
		inboxIdeas: defineQuery(() => {
			return zql.contentIdea
				.where('userId', userID)
				.where('status', 'inbox')
				.orderBy('createdAt', 'desc')
				.all();
		}),
		/** Single idea by ID  */
		ideaById: defineQuery(validator(vUuidV7()), ({ args: ideaId }) => {
			return zql.contentIdea.where('userId', userID).where('id', ideaId).limit(1);
		}),
		/** Artifacts for a specific idea */
		artifactsByIdeaId: defineQuery(validator(vUuidV7()), ({ args: ideaId }) => {
			return zql.contentArtifact
				.where('userId', userID)
				.where('ideaId', ideaId)
				.orderBy('createdAt', 'desc')
				.all();
		}),
		/** Single artifact by ID */
		artifactById: defineQuery(validator(vUuidV7()), ({ args: artifactId }) => {
			return zql.contentArtifact.where('userId', userID).where('id', artifactId).limit(1);
		}),
		/** User's content settings */
		userSettings: defineQuery(() => {
			return zql.contentSettings.where('userId', userID).limit(1);
		}),
		/** All artifacts with planned publish dates (for timeline) */
		scheduledArtifacts: defineQuery(() => {
			return zql.contentArtifact.where('userId', userID).orderBy('plannedPublishDate', 'asc').all();
		}),
		/** Recent artifacts by type (for few-shot examples in prompts) */
		recentArtifactsByType: defineQuery(
			validator(v.picklist(ARTIFACT_TYPES)),
			({ args: artifactType }) => {
				return zql.contentArtifact
					.where('userId', userID)
					.where('artifactType', artifactType)
					.orderBy('createdAt', 'desc')
					.limit(3);
			}
		),
		/** Recent ideas with content (for few-shot examples in prompts) */
		recentIdeasWithContent: defineQuery(() => {
			return zql.contentIdea.where('userId', userID).orderBy('updatedAt', 'desc').limit(5);
		}),
		/**  All artifacts for a user (for filtering examples client-side) */
		allArtifacts: defineQuery(() => {
			return zql.contentArtifact.where('userId', userID).orderBy('createdAt', 'desc').all();
		})
	});
}
