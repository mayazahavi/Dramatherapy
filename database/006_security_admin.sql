-- Apply only after 005 on an approved isolated test database. Owner-only.
BEGIN;
ALTER TABLE stage_security.staff_passkeys ADD COLUMN setup_password boolean NOT NULL DEFAULT false;
ALTER TABLE stage_security.staff_passkeys ADD CHECK (NOT setup_password OR credential_id IS NULL);
CREATE TABLE stage_security.administrators (
  staff_key bytea PRIMARY KEY REFERENCES public.stage_facilitators(key_hash) ON DELETE CASCADE
);
CREATE TABLE stage_security.admin_audit (
  at timestamptz NOT NULL DEFAULT clock_timestamp(),
  actor bytea NOT NULL, target bytea NOT NULL,
  action text NOT NULL CHECK (action IN ('create','enroll','replace','recover','disable','enable'))
);
ALTER TABLE stage_security.administrators ENABLE ROW LEVEL SECURITY;
ALTER TABLE stage_security.admin_audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON stage_security.administrators, stage_security.admin_audit FROM PUBLIC, anon, authenticated, service_role, stage_preview_reader;

CREATE FUNCTION stage_security.is_admin(actor bytea, gen uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
 SELECT EXISTS (SELECT 1 FROM stage_security.administrators a
 JOIN public.stage_facilitators f ON f.key_hash=a.staff_key
 JOIN stage_security.staff_passkeys p ON p.staff_key=a.staff_key
 WHERE a.staff_key=actor AND f.enabled AND f.password_hash IS NOT NULL
 AND p.generation=gen AND p.credential_id IS NOT NULL)
$$;
CREATE FUNCTION stage_security.admin_list(actor bytea, gen uuid)
RETURNS TABLE(username text, enabled boolean, status text, expires_at timestamptz, needs_password boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
 IF NOT stage_security.is_admin(actor,gen) THEN RAISE EXCEPTION 'permission denied'; END IF;
 RETURN QUERY SELECT f.username,f.enabled,
   CASE WHEN NOT f.enabled THEN 'disabled' WHEN p.credential_id IS NOT NULL THEN 'registered'
        WHEN p.enrollment_until > clock_timestamp() THEN 'pending' WHEN p.staff_key IS NOT NULL THEN 'expired' ELSE 'unregistered' END,
   p.enrollment_until,coalesce(p.setup_password,false)
 FROM public.stage_facilitators f LEFT JOIN stage_security.staff_passkeys p ON p.staff_key=f.key_hash
 WHERE f.username IS NOT NULL AND f.password_hash IS NOT NULL
 AND NOT EXISTS (SELECT 1 FROM stage_security.administrators a WHERE a.staff_key=f.key_hash)
 ORDER BY f.username LIMIT 201;
END $$;

-- All mutations are constrained to non-admin staff and authorized by the
-- active administrator's current Passkey generation. No generic SQL endpoint.
CREATE FUNCTION stage_security.admin_change(actor bytea, gen uuid, operation text, user_name text,
 new_key bytea, new_generation uuid, code_hash bytea, placeholder_salt bytea, placeholder_hash bytea)
RETURNS TABLE(target_key bytea, expires_at timestamptz, needs_password boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE target bytea; was_enabled boolean; change_password boolean; previous_setup boolean;
 deadline timestamptz := clock_timestamp()+interval '30 minutes';
BEGIN
 -- Hold the actor's membership and credential until the mutation commits,
 -- so concurrent credential resets or removal cannot race the authorization.
 PERFORM 1 FROM stage_security.administrators a
 JOIN public.stage_facilitators f ON f.key_hash=a.staff_key
 JOIN stage_security.staff_passkeys p ON p.staff_key=a.staff_key
 WHERE a.staff_key=actor AND f.enabled AND f.password_hash IS NOT NULL
 AND p.generation=gen AND p.credential_id IS NOT NULL FOR SHARE OF a,f,p;
 IF NOT FOUND THEN RAISE EXCEPTION 'permission denied'; END IF;
 IF operation NOT IN ('create','enroll','replace','recover','disable','enable')
 OR user_name !~ '^[^[:space:]@]+@[a-z0-9.-]+\.[a-z]{2,63}$'
 OR length(user_name)>48 OR octet_length(new_key)<>32 OR octet_length(code_hash)<>32
 OR octet_length(placeholder_salt)<>16 OR octet_length(placeholder_hash)<>64
 OR new_generation IS NULL THEN RAISE EXCEPTION 'invalid input'; END IF;
 SELECT f.key_hash,f.enabled INTO target,was_enabled FROM public.stage_facilitators f
 WHERE f.username=user_name AND f.password_hash IS NOT NULL FOR UPDATE;
 IF target IS NOT NULL AND EXISTS (SELECT 1 FROM stage_security.administrators a WHERE a.staff_key=target)
 THEN RAISE EXCEPTION 'administrator account protected'; END IF;
 IF operation='create' THEN
   IF target IS NOT NULL THEN RAISE EXCEPTION 'account exists'; END IF;
   target:=new_key;
   INSERT INTO public.stage_facilitators(key_hash,username,password_salt,password_hash)
   VALUES(target,user_name,placeholder_salt,placeholder_hash);
   change_password:=true;
 ELSIF target IS NULL THEN RAISE EXCEPTION 'account unavailable';
 ELSIF operation='disable' THEN
   IF NOT was_enabled THEN RAISE EXCEPTION 'already disabled'; END IF;
   UPDATE public.stage_facilitators SET enabled=false WHERE key_hash=target;
   DELETE FROM stage_security.staff_passkeys WHERE staff_key=target;
   INSERT INTO stage_security.admin_audit(actor,target,action) VALUES(actor,target,operation);
   RETURN QUERY SELECT target,NULL::timestamptz,false;
   RETURN;
 ELSE
   IF (operation='enable' AND was_enabled) OR (operation<>'enable' AND NOT was_enabled)
     THEN RAISE EXCEPTION 'account state changed'; END IF;
   SELECT p.setup_password INTO previous_setup FROM stage_security.staff_passkeys p WHERE p.staff_key=target FOR UPDATE;
   IF operation='enroll' AND FOUND THEN RAISE EXCEPTION 'already provisioned'; END IF;
   IF operation='replace' AND NOT FOUND THEN RAISE EXCEPTION 'not provisioned'; END IF;
   change_password:=operation IN ('recover','enable') OR coalesce(previous_setup,false);
   IF change_password THEN UPDATE public.stage_facilitators
     SET enabled=true,password_salt=placeholder_salt,password_hash=placeholder_hash WHERE key_hash=target;
   END IF;
 END IF;
 INSERT INTO stage_security.staff_passkeys(staff_key,generation,enrollment_hash,enrollment_until,setup_password)
 VALUES(target,new_generation,code_hash,deadline,change_password)
 ON CONFLICT(staff_key) DO UPDATE SET generation=excluded.generation,
 credential_id=NULL,credential_public_key=NULL,sign_count=0,registered_at=NULL,last_used=NULL,
 enrollment_hash=excluded.enrollment_hash,enrollment_until=excluded.enrollment_until,setup_password=excluded.setup_password;
 INSERT INTO stage_security.admin_audit(actor,target,action) VALUES(actor,target,operation);
 RETURN QUERY SELECT target,deadline,change_password;
END $$;

-- A new/recovered staff member chooses their own password during one-time
-- Passkey enrollment. Both password and credential commit together.
CREATE FUNCTION stage_security.complete_setup(target bytea, gen uuid, code_hash bytea,
 pass_id text, pass_public bytea, counter bigint, new_salt bytea, new_hash bytea)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
 IF octet_length(new_salt)<>16 OR octet_length(new_hash)<>64 OR octet_length(code_hash)<>32
 THEN RETURN false; END IF;
 PERFORM 1 FROM public.stage_facilitators f WHERE f.key_hash=target AND f.enabled FOR UPDATE;
 IF NOT FOUND THEN RETURN false; END IF;
 UPDATE stage_security.staff_passkeys SET credential_id=pass_id,credential_public_key=pass_public,
 sign_count=counter,enrollment_hash=NULL,enrollment_until=NULL,registered_at=clock_timestamp(),
 last_used=clock_timestamp(),setup_password=false
 WHERE staff_key=target AND generation=gen AND enrollment_hash=code_hash
 AND enrollment_until>clock_timestamp() AND credential_id IS NULL AND setup_password;
 IF NOT FOUND THEN RETURN false; END IF;
 UPDATE public.stage_facilitators SET password_salt=new_salt,password_hash=new_hash WHERE key_hash=target;
 RETURN true;
END $$;

REVOKE ALL ON FUNCTION stage_security.is_admin(bytea,uuid),
 stage_security.admin_list(bytea,uuid),
 stage_security.admin_change(bytea,uuid,text,text,bytea,uuid,bytea,bytea,bytea),
 stage_security.complete_setup(bytea,uuid,bytea,text,bytea,bigint,bytea,bytea) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION stage_security.is_admin(bytea,uuid),
 stage_security.admin_list(bytea,uuid),
 stage_security.admin_change(bytea,uuid,text,text,bytea,uuid,bytea,bytea,bytea),
 stage_security.complete_setup(bytea,uuid,bytea,text,bytea,bigint,bytea,bytea) TO stage_preview_reader;
COMMIT;
