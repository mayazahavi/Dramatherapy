-- Operator-only, once on a reviewed test database AFTER preview-reader.sql.
-- No changes to the existing staff registry or treatment/room data.
BEGIN;
CREATE SCHEMA stage_security;
REVOKE ALL ON SCHEMA stage_security FROM PUBLIC;
CREATE TABLE stage_security.staff_passkeys (
  staff_key bytea PRIMARY KEY REFERENCES public.stage_facilitators(key_hash) ON DELETE CASCADE,
  generation uuid NOT NULL,
  credential_id text UNIQUE CHECK (length(credential_id) BETWEEN 1 AND 1400),
  credential_public_key bytea,
  sign_count bigint NOT NULL DEFAULT 0 CHECK (sign_count BETWEEN 0 AND 4294967295),
  enrollment_hash bytea,
  enrollment_until timestamptz,
  registered_at timestamptz,
  last_used timestamptz,
  CHECK ((credential_id IS NULL AND credential_public_key IS NULL AND registered_at IS NULL AND
          enrollment_hash IS NOT NULL AND octet_length(enrollment_hash) = 32 AND enrollment_until IS NOT NULL)
      OR (credential_id IS NOT NULL AND credential_public_key IS NOT NULL AND registered_at IS NOT NULL AND
          enrollment_hash IS NULL AND enrollment_until IS NULL))
);
ALTER TABLE stage_security.staff_passkeys ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON stage_security.staff_passkeys FROM PUBLIC;
GRANT USAGE ON SCHEMA stage_security TO stage_preview_reader;
GRANT SELECT ON stage_security.staff_passkeys TO stage_preview_reader;
-- Runtime cannot create, delete, reassign or reset accounts. Operator provisions rows.
GRANT UPDATE (credential_id, credential_public_key, sign_count, enrollment_hash,
  enrollment_until, registered_at, last_used) ON stage_security.staff_passkeys TO stage_preview_reader;
CREATE POLICY stage_passkey_reader ON stage_security.staff_passkeys
  FOR SELECT TO stage_preview_reader USING (true);
CREATE POLICY stage_passkey_use ON stage_security.staff_passkeys
  FOR UPDATE TO stage_preview_reader USING (true) WITH CHECK (true);
COMMIT;
