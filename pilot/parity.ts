import type { Rows } from './schema.ts';
import type {
	User,
	ContentIdea,
	ContentArtifact,
	ContentSetting
} from '../src/lib/zero/zero-schema.gen.ts';
type Before = {
	user: User;
	contentIdea: ContentIdea;
	contentArtifact: ContentArtifact;
	contentSettings: ContentSetting;
};
type Matches<T extends true> = T;
export type SameRows = Matches<Rows extends Before ? (Before extends Rows ? true : false) : false>;
export type SameTables = Matches<keyof Rows extends keyof Before ? true : false>;
