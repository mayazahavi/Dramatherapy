-- One-time setup for the existing team registry, never run on server startup.
-- The new role cannot log in until a password is set separately.
CREATE ROLE stage_preview_reader NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE
  NOINHERIT NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 5;
GRANT USAGE ON SCHEMA public TO stage_preview_reader;
GRANT SELECT (key_hash, username, enabled, password_hash, password_salt)
  ON public.stage_facilitators TO stage_preview_reader;
CREATE POLICY stage_preview_active_staff ON public.stage_facilitators
  FOR SELECT TO stage_preview_reader
  USING (enabled AND username IS NOT NULL AND password_hash IS NOT NULL AND password_salt IS NOT NULL);
