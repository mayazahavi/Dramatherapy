-- One installation per organisation. Run with the database owner, in a transaction.
-- Existing legacy registry remains unchanged for rollback. Do not run both login
-- services against a deployment. Disable the legacy service before cut-over.
CREATE SCHEMA IF NOT EXISTS stage_ops;
REVOKE ALL ON SCHEMA stage_ops FROM PUBLIC;
CREATE TABLE IF NOT EXISTS stage_ops.accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text UNIQUE NOT NULL CHECK (email=lower(trim(email)) AND char_length(email) BETWEEN 3 AND 254),
  name text NOT NULL, full_name text NOT NULL,
  address text NOT NULL CHECK (address IN ('neutral','feminine','masculine')),
  role text NOT NULL CHECK (role IN ('admin','therapist')),
  status text NOT NULL CHECK (status IN ('invited','active','suspended')),
  salt bytea, verifier bytea,
  version int NOT NULL DEFAULT 1,
  epoch int NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(), activated_at timestamptz,
  CHECK ((status='invited' AND salt IS NULL AND verifier IS NULL)
    OR (status<>'invited' AND salt IS NOT NULL AND verifier IS NOT NULL AND octet_length(salt)=16 AND octet_length(verifier)=64))
);
CREATE INDEX IF NOT EXISTS stage_account_status ON stage_ops.accounts(role,status);
CREATE TABLE IF NOT EXISTS stage_ops.meetings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  creator uuid NOT NULL REFERENCES stage_ops.accounts,
  starts timestamptz NOT NULL, duration int NOT NULL CHECK (duration BETWEEN 1 AND 1440),
  capacity int NOT NULL CHECK (capacity BETWEEN 1 AND 9),
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 100),
  mode text NOT NULL CHECK (mode IN ('individual','group')),
  version int NOT NULL DEFAULT 1,
  status text NOT NULL DEFAULT 'planned' CHECK (status IN ('planned','opened','cancelled','ended','interrupted'))
);
CREATE TABLE IF NOT EXISTS stage_ops.assignments (
  meeting uuid NOT NULL REFERENCES stage_ops.meetings, staff uuid NOT NULL REFERENCES stage_ops.accounts,
  seat smallint NOT NULL CHECK (seat IN (1,2)), PRIMARY KEY(meeting,staff), UNIQUE(meeting,seat)
);
CREATE INDEX IF NOT EXISTS stage_assignment_staff ON stage_ops.assignments(staff);
CREATE TABLE IF NOT EXISTS stage_ops.links (
  digest bytea PRIMARY KEY CHECK (octet_length(digest)=32),
  account uuid REFERENCES stage_ops.accounts, meeting uuid REFERENCES stage_ops.meetings,
  purpose text NOT NULL CHECK (purpose IN ('activate','reset','guest','cohost')),
  CHECK ((purpose='guest' AND account IS NULL AND meeting IS NOT NULL)
    OR (purpose='cohost' AND account IS NOT NULL AND meeting IS NOT NULL)
    OR (purpose IN ('activate','reset') AND account IS NOT NULL AND meeting IS NULL)),
  expires timestamptz NOT NULL, used_at timestamptz, revoked_at timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS stage_live_account_link ON stage_ops.links(account)
  WHERE meeting IS NULL AND used_at IS NULL AND revoked_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS stage_live_guest_link ON stage_ops.links(meeting,purpose)
  WHERE used_at IS NULL AND revoked_at IS NULL;
CREATE TABLE IF NOT EXISTS stage_ops.audit (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  occurred timestamptz NOT NULL DEFAULT now(), actor uuid REFERENCES stage_ops.accounts,
  action text NOT NULL, target uuid NOT NULL
);
REVOKE ALL ON ALL TABLES IN SCHEMA stage_ops FROM PUBLIC;
-- The development server uses a dedicated runtime role. Other roles are denied
-- by default, even if a hosting provider later grants them table privileges.
ALTER TABLE stage_ops.accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE stage_ops.assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE stage_ops.links ENABLE ROW LEVEL SECURITY;
ALTER TABLE stage_ops.meetings ENABLE ROW LEVEL SECURITY;
ALTER TABLE stage_ops.audit ENABLE ROW LEVEL SECURITY;
-- Import registered identities only, never operator keys or pending legacy invitations.
DO $$
BEGIN
  IF EXISTS (SELECT FROM information_schema.columns
    WHERE table_schema='public' AND table_name='stage_facilitators' AND column_name='password_hash') THEN
    INSERT INTO stage_ops.accounts(email,name,full_name,address,role,status,salt,verifier,activated_at)
      SELECT lower(trim(username)),'מנחה','מנחה','neutral','therapist',
        CASE WHEN enabled THEN 'active' ELSE 'suspended' END, password_salt,password_hash,registered_at
      FROM public.stage_facilitators WHERE password_hash IS NOT NULL
      ON CONFLICT(email) DO NOTHING;
  END IF;
END $$;
