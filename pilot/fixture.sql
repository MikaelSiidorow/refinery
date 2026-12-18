-- Synthetic data for a new, disposable database only.
INSERT INTO "user" (id,github_id,username,created_at,updated_at,access_status,access_requested_at,is_super_admin)
VALUES (uuidv7(),1,'fixture',now(),now(),'approved',now(),false) RETURNING id AS uid \gset
INSERT INTO session VALUES (repeat('x',64),:'uid',now()+interval '1 day');
INSERT INTO connected_account (id,user_id,provider,provider_account_id,access_token,created_at,updated_at)
VALUES (uuidv7(),:'uid','fixture','foo',gen_random_uuid()::text,now(),now());
INSERT INTO content_idea (id,user_id,one_liner,content,status,tags,created_at,updated_at)
VALUES (uuidv7(),:'uid','test','original','ready',ARRAY['å','café'],now(),now()) RETURNING id AS idea \gset
INSERT INTO content_settings VALUES (uuidv7(),:'uid','a','b','c','d',now(),now());
INSERT INTO content_artifact (id,user_id,idea_id,content,artifact_type,status,created_at,updated_at)
VALUES (uuidv7(),:'uid',:'idea','test','thread','draft',now(),now());
CREATE PUBLICATION refinery_pilot_sync FOR TABLE public."user", public.content_idea, public.content_settings, public.content_artifact;
