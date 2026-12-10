CREATE TABLE IF NOT EXISTS stage_facilitators (
  key_hash bytea PRIMARY KEY CHECK (octet_length(key_hash) = 32),
  enabled boolean NOT NULL DEFAULT true,
  registered_at timestamptz NOT NULL DEFAULT now()
);
