-- Run with psql -XqAt. Compare only while all application writers are stopped.
-- A missing table or insufficient privileges must fail the snapshot.
\set ON_ERROR_STOP on
BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL TIME ZONE 'UTC';
SET LOCAL DateStyle = 'ISO, YMD';
SET LOCAL row_security = off;

-- Hash full rows in primary key order. Never print tokens, sessions or content.
SELECT format($query$
    SELECT %L, count(*),
           encode(sha256(convert_to(coalesce(string_agg(
               encode(sha256(convert_to(to_jsonb(t)::text, 'UTF8')), 'hex'),
               '' ORDER BY t.id::text COLLATE "C"), ''), 'UTF8')), 'hex')
    FROM public.%I AS t
$query$, name, name)
FROM unnest(ARRAY['user', 'session', 'connected_account', 'content_idea',
                  'content_settings', 'content_artifact']) AS tables(name)
ORDER BY name COLLATE "C"
\gexec
COMMIT;
