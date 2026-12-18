# Refinery Architecture

Deep dive into database schema, Hirsi sync patterns, and data architecture.

## Design Principles

1. **UUID Primary Keys** - UUIDv7 for distributed sync and timestamp ordering
2. **Snake Case** - Database naming convention (`content_idea` not `contentIdeas`)
3. **Timestamps Pattern** - Consistent `createdAt`/`updatedAt` across all tables
4. **Hirsi Compatibility** - Simple relations that sync efficiently
5. **User-Centric** - All user data isolated by `userId` for security and multi-tenancy
6. **Local-First** - Hirsi provides offline capability with server sync

## Database Schema

### Core Tables

#### `user`

Authentication and profile data from GitHub OAuth.

```typescript
{
  id: uuid (PK, UuidV7),
  githubId: integer UNIQUE NOT NULL,
  username: text NOT NULL,
  email: text,
  avatarUrl: text,
  createdAt: timestamp NOT NULL,
  updatedAt: timestamp NOT NULL
}
```

#### `session`

Session-based authentication using Oslo libraries.

```typescript
{
  id: varchar(64) (PK),          // SHA256 hash of session token
  userId: uuid (FK -> user.id) NOT NULL,
  expiresAt: timestamp NOT NULL
}
```

**Note**: Session ID is NOT a UUID - it's a hash of the session token for security.

#### `connected_account`

OAuth connections to content platforms (LinkedIn, Bluesky) for importing posts.

```typescript
{
  id: uuid (PK, UuidV7),
  userId: uuid (FK -> user.id) NOT NULL,
  provider: text NOT NULL,       // 'linkedin' | 'bluesky'
  providerAccountId: text NOT NULL,
  username: text,
  accessToken: text (Encrypted),
  refreshToken: text (Encrypted | null),
  expiresAt: timestamp,
  createdAt: timestamp NOT NULL,
  updatedAt: timestamp NOT NULL
}
```

**Encryption**: Tokens are encrypted at the database level using custom `Encrypted` type.

#### `content_idea`

The content bank - central to the app's value proposition.

```typescript
{
  id: uuid (PK, UuidV7),
  userId: uuid (FK -> user.id) NOT NULL,
  oneLiner: text NOT NULL,       // The hook/key insight
  status: idea_status NOT NULL DEFAULT 'inbox',
  content: text NOT NULL DEFAULT '',
  notes: text NOT NULL DEFAULT '',
  tags: text[] NOT NULL DEFAULT '{}',
  createdAt: timestamp NOT NULL,
  updatedAt: timestamp NOT NULL
}
```

**Status Flow**: `inbox` → `developing` → `ready` → `published` (or `archived`/`cancelled`)

**Tags**: Stored as PostgreSQL text array for efficient querying and filtering.

#### `content_settings`

User's brand voice and content strategy (formerly `brand_foundation`).

```typescript
{
  id: uuid (PK, UuidV7),
  userId: uuid (FK -> user.id) UNIQUE NOT NULL,
  targetAudience: text NOT NULL DEFAULT '',
  brandVoice: text NOT NULL DEFAULT '',
  contentPillars: text NOT NULL DEFAULT '',
  uniquePerspective: text NOT NULL DEFAULT '',
  createdAt: timestamp NOT NULL,
  updatedAt: timestamp NOT NULL
}
```

**Pattern**: One row per user (upsert pattern). These settings inform AI prompt generation.

#### `content_artifact`

Published or drafted content pieces derived from ideas.

```typescript
{
  id: uuid (PK, UuidV7),
  userId: uuid (FK -> user.id) NOT NULL,
  ideaId: uuid (FK -> content_idea.id) NOT NULL,
  title: text,
  content: text NOT NULL,
  artifactType: artifact_type NOT NULL,
  platform: text,                    // 'twitter', 'linkedin', 'blog', etc.
  status: artifact_status NOT NULL DEFAULT 'draft',

  // Publishing
  plannedPublishDate: timestamp,
  publishedAt: timestamp,
  publishedUrl: text,

  // Analytics (manually tracked)
  impressions: integer,
  likes: integer,
  comments: integer,
  shares: integer,
  notes: text,

  // Import tracking
  importedFrom: text,                // 'linkedin' | 'bluesky' | null
  externalId: text,                  // Original post ID from platform

  createdAt: timestamp NOT NULL,
  updatedAt: timestamp NOT NULL
}
```

**Artifact Types**: `twitter_thread`, `linkedin_post`, `blog_post`, `newsletter`, `carousel`, etc.

**Status Flow**: `draft` → `ready` → `published`

### Enums

```typescript
// Idea lifecycle
idea_status: 'inbox' | 'developing' | 'ready' | 'published' | 'archived' | 'cancelled'

// Artifact formats
artifact_type: See ARTIFACT_TYPES constant (20+ types)

// Artifact readiness
artifact_status: 'draft' | 'ready' | 'published'
```

### Relations

```
user
  ├─ content_settings (1:1)
  ├─ content_idea (1:many)
  ├─ content_artifact (1:many)
  └─ connected_account (1:many)

content_idea
  └─ content_artifact (1:many)
```

**Design Note**: No version history table yet - considering adding `idea_version` for tracking content evolution.

## Hirsi sync

The server owns the Drizzle schema. The build selects four application
tables and generates typed browser data. The browser never imports the
database client. Sessions and connected accounts remain server-only.

Each approved user gets a worker-backed client in the app layout. Named
queries in `src/lib/sync/queries.ts` close over the user ID. The private
query endpoint reconstructs those definitions from the approved session.
Both endpoints retain their v57 paths. Only the syncer can reach the
callback service. The browser-facing app denies these routes.

The optimistic bodies in `src/lib/sync/mutators.ts` run synchronously
with stable IDs and transaction time. Server writes in `writes.server.ts`
validate input and check ownership inside the Drizzle transaction. Hirsi
serializes duplicate deliveries and records permanent refusals. A local
save can survive a restart while server approval is still pending.

```ts
const z = get_z();
const ideaQuery = z.q(z.queries.allIdeas());
const schedule = z.q(z.queries.scheduledArtifacts());
```

### Tag Filtering

```typescript
// Filter happens client-side after query
const ideas = ideaQuery.data.filter(
	(idea) => selectedTags.length === 0 || selectedTags.some((tag) => idea.tags.includes(tag))
);
```

### Search Across Content

Uses Fuse.js for client-side fuzzy search:

```typescript
import Fuse from 'fuse.js';

const fuse = new Fuse(ideas, {
	keys: ['oneLiner', 'content', 'notes', 'tags'],
	threshold: 0.3
});

const results = fuse.search(searchTerm);
```

## Type Safety

### Type Derivation

Never define separate types - derive from schemas:

```typescript
// ✅ Derive from Drizzle
export type ContentIdea = typeof contentIdea.$inferSelect;
export type ContentArtifact = typeof contentArtifact.$inferSelect;

// ❌ Don't manually define
type ContentIdea = {
	id: string;
	userId: string;
	// ...
};
```

### UUID Type Safety

UUIDs use branded type to prevent mixing with regular strings:

```typescript
// UuidV7 is a branded type
import type { UuidV7 } from '#lib/utils.js';

// Generated with validation
const id = generateId(); // Returns UuidV7
```

### Type-Safe Utilities

```typescript
// ✅ Type-safe non-empty check
if (isNonEmpty(ideas)) {
	// ideas is Idea[], not Idea[] | []
}

// ✅ Non-null assertion with runtime check
const user = must(maybeUser, 'User must exist');

// ✅ Runtime assertion
assert(ideas.length > 0, 'Must have ideas');
```

## Future Considerations

### Planned Additions

1. **Version History** - Track content evolution

   ```typescript
   content_idea_version {
     id: uuid (PK),
     ideaId: uuid (FK),
     content: text,
     versionNumber: integer,
     createdAt: timestamp
   }
   ```

2. **Collaboration** - Share ideas with teammates
   ```typescript
   idea_collaborator {
     ideaId: uuid (FK),
     userId: uuid (FK),
     permission: 'view' | 'edit'
   }
   ```

### Not Planned

- Multi-user real-time editing (complexity not worth it)
- AI integration (prompts stay copy-paste only)
- OAuth auto-posting (manual publishing keeps authenticity)

## Migration strategy

Generate and review SQL with `pnpm db:generate`. Verify migration replay,
backup restoration, the sync publication and the generated client schema
before deployment. The standalone runtime assumes a fixed schema. Coordinate
schema changes explicitly with replica provisioning and the client release.
See the [maintenance plan](../pilot/maintenance.md).

## Best Practices

1. **Always use Hirsi mutators** - Don't bypass with direct DB access
2. **Keep queries simple** - Complex filtering happens client-side
3. **Derive types from schemas** - Single source of truth
4. **Test migrations locally** - Before deploying to production
5. **Use branded types** - UuidV7, Encrypted prevent mistakes
6. **Validate with Valibot** - Runtime type safety for user inputs
7. **Index frequently queried columns** - userId, status, timestamps

---

For deployment architecture, see `docs/DEPLOY.md`.
For design system, see `docs/design-system.md`.
