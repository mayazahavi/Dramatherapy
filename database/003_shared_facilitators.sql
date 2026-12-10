-- For a NEW project registry only, inside the same transaction as provisioning.
CREATE TABLE public.stage_facilitators (
  key_hash bytea PRIMARY KEY CHECK (octet_length(key_hash) = 32),
  enabled boolean NOT NULL DEFAULT true,
  registered_at timestamptz NOT NULL DEFAULT now(),
  username text UNIQUE,
  password_salt bytea,
  password_hash bytea,
  CHECK ((username IS NULL AND password_salt IS NULL AND password_hash IS NULL) OR
    (username IS NOT NULL AND length(username) BETWEEN 3 AND 48 AND
     password_salt IS NOT NULL AND octet_length(password_salt) = 16 AND
     password_hash IS NOT NULL AND octet_length(password_hash) = 64))
);
ALTER TABLE public.stage_facilitators ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.stage_facilitators FROM PUBLIC, anon, authenticated, service_role;
