import * as v from 'valibot';
import { vShortString, vUuidV7 } from '#lib/utils/validators.js';
import { IDEA_STATUSES } from '#lib/constants/idea-statuses.js';
import { ARTIFACT_TYPES } from '#lib/constants/artifact-types.js';
import { ARTIFACT_STATUSES } from '#lib/constants/artifact-statuses.js';

const metric = v.optional(
	v.pipe(v.number(), v.integer(), v.minValue(-2_147_483_648), v.maxValue(2_147_483_647))
);
const timestamp = v.optional(
	v.pipe(
		v.number(),
		v.integer(),
		v.check((ms) => Number.isFinite(new Date(ms).getTime()))
	)
);

export const createContentIdeaSchema = v.object({
	id: vUuidV7(),
	oneLiner: vShortString()
});

export const updateContentIdeaSchema = v.object({
	id: vUuidV7(),
	oneLiner: v.optional(vShortString()),
	status: v.optional(v.picklist(IDEA_STATUSES)),
	content: v.optional(v.string()),
	tags: v.optional(v.array(v.string()))
});

export const upsertContentSettingsSchema = v.object({
	id: v.optional(vUuidV7()),
	targetAudience: v.string(),
	brandVoice: v.string(),
	contentPillars: v.string(),
	uniquePerspective: v.string()
});

export const createContentArtifactSchema = v.object({
	id: vUuidV7(),
	ideaId: vUuidV7(),
	title: v.optional(v.string()),
	content: v.string(),
	artifactType: v.picklist(ARTIFACT_TYPES),
	platform: v.optional(v.string()),
	plannedPublishDate: timestamp
});

export const updateContentArtifactSchema = v.object({
	id: vUuidV7(),
	title: v.optional(v.string()),
	content: v.optional(v.string()),
	artifactType: v.optional(v.picklist(ARTIFACT_TYPES)),
	platform: v.optional(v.string()),
	status: v.optional(v.picklist(ARTIFACT_STATUSES)),
	plannedPublishDate: timestamp,
	publishedAt: timestamp,
	publishedUrl: v.optional(v.string()),
	impressions: metric,
	likes: metric,
	comments: metric,
	shares: metric,
	notes: v.optional(v.string())
});

export function validator<S extends v.GenericSchema>(schema: S) {
	return { parse: (value: unknown) => v.parse(schema, value) };
}
