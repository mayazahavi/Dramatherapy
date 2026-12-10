ALTER TABLE stage_facilitators ADD COLUMN IF NOT EXISTS username text;
ALTER TABLE stage_facilitators ADD COLUMN IF NOT EXISTS password_salt bytea;
ALTER TABLE stage_facilitators ADD COLUMN IF NOT EXISTS password_hash bytea;
CREATE UNIQUE INDEX IF NOT EXISTS stage_staff_username ON stage_facilitators(username) WHERE username IS NOT NULL;
