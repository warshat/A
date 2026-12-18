-- Enforce one shared namespace for owner emails and subaccount login names.
-- Application checks remain for friendly errors; this trigger closes race conditions.

BEGIN;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM app_users a JOIN app_users b ON a.id < b.id
    WHERE (a.email IS NOT NULL AND b.login_name IS NOT NULL AND lower(a.email) = lower(b.login_name))
       OR (b.email IS NOT NULL AND a.login_name IS NOT NULL AND lower(b.email) = lower(a.login_name))
  ) OR EXISTS (
    SELECT 1 FROM app_users
    WHERE email IS NOT NULL AND login_name IS NOT NULL AND lower(email) = lower(login_name)
  ) THEN
    RAISE EXCEPTION 'Existing email/login-name collision must be resolved before migration 013';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION enforce_app_user_identity_uniqueness()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  identity_values TEXT[];
  identity_value TEXT;
BEGIN
  IF NEW.email IS NOT NULL AND NEW.login_name IS NOT NULL
     AND lower(btrim(NEW.email)) = lower(btrim(NEW.login_name)) THEN
    RAISE EXCEPTION 'Email and login name must be different'
      USING ERRCODE = '23505', CONSTRAINT = 'app_users_identity_cross_unique';
  END IF;

  SELECT COALESCE(array_agg(value ORDER BY value), ARRAY[]::TEXT[])
    INTO identity_values
  FROM (
    SELECT DISTINCT lower(btrim(raw_value)) AS value
    FROM unnest(ARRAY[NEW.email, NEW.login_name]) AS candidate(raw_value)
    WHERE raw_value IS NOT NULL AND btrim(raw_value) <> ''
  ) identities;

  -- Lock identity strings in a stable order so concurrent cross-column claims serialize.
  FOREACH identity_value IN ARRAY identity_values LOOP
    PERFORM pg_advisory_xact_lock(hashtextextended(identity_value, 0));
  END LOOP;

  IF EXISTS (
    SELECT 1
    FROM app_users existing
    WHERE existing.id IS DISTINCT FROM NEW.id
      AND (
        lower(existing.email) = ANY(identity_values)
        OR lower(existing.login_name) = ANY(identity_values)
      )
  ) THEN
    RAISE EXCEPTION 'Email or login name is already in use'
      USING ERRCODE = '23505', CONSTRAINT = 'app_users_identity_cross_unique';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS app_users_identity_cross_unique_trigger ON app_users;
CREATE TRIGGER app_users_identity_cross_unique_trigger
BEFORE INSERT OR UPDATE OF email, login_name ON app_users
FOR EACH ROW EXECUTE FUNCTION enforce_app_user_identity_uniqueness();

COMMIT;
