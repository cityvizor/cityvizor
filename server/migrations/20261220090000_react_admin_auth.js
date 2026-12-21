// Better Auth 1.7.29 and Cityvizor account integration.
exports.up = knex =>
  knex.raw(`
  CREATE SCHEMA cityvizor_auth;
  CREATE TABLE cityvizor_auth."user" (
    id text PRIMARY KEY,
    name text NOT NULL,
    email text NOT NULL UNIQUE,
    "emailVerified" boolean NOT NULL DEFAULT false,
    image text,
    "createdAt" timestamptz NOT NULL DEFAULT now(),
    "updatedAt" timestamptz NOT NULL DEFAULT now(),
    "twoFactorEnabled" boolean NOT NULL DEFAULT false,
    recovery_tested_at timestamptz
  );
  CREATE TABLE cityvizor_auth.session (
    id text PRIMARY KEY,
    "expiresAt" timestamptz NOT NULL,
    token text NOT NULL UNIQUE,
    "createdAt" timestamptz NOT NULL DEFAULT now(),
    "updatedAt" timestamptz NOT NULL DEFAULT now(),
    "ipAddress" text,
    "userAgent" text,
    "userId" text NOT NULL REFERENCES cityvizor_auth."user"(id) ON DELETE CASCADE,
    "mfaVerified" boolean NOT NULL DEFAULT false
  );
  CREATE INDEX ON cityvizor_auth.session ("userId");
  CREATE TABLE cityvizor_auth.recovery_email (
    session_id text PRIMARY KEY REFERENCES cityvizor_auth.session(id) ON DELETE CASCADE,
    email text NOT NULL,
    digest text NOT NULL,
    expires_at timestamptz NOT NULL
  );
  CREATE TABLE cityvizor_auth.account (
    id text PRIMARY KEY,
    "accountId" text NOT NULL,
    "providerId" text NOT NULL,
    "userId" text NOT NULL REFERENCES cityvizor_auth."user"(id) ON DELETE CASCADE,
    "accessToken" text,
    "refreshToken" text,
    "idToken" text,
    "accessTokenExpiresAt" timestamptz,
    "refreshTokenExpiresAt" timestamptz,
    scope text,
    password text,
    "createdAt" timestamptz NOT NULL DEFAULT now(),
    "updatedAt" timestamptz NOT NULL DEFAULT now()
  );
  CREATE INDEX ON cityvizor_auth.account ("userId");
  CREATE TABLE cityvizor_auth.verification (
    id text PRIMARY KEY,
    identifier text NOT NULL,
    value text NOT NULL,
    "expiresAt" timestamptz NOT NULL,
    "createdAt" timestamptz NOT NULL DEFAULT now(),
    "updatedAt" timestamptz NOT NULL DEFAULT now()
  );
  CREATE INDEX ON cityvizor_auth.verification (identifier);
  CREATE TABLE cityvizor_auth."rateLimit" (
    id text PRIMARY KEY,
    key text NOT NULL UNIQUE,
    count integer NOT NULL,
    "lastRequest" bigint NOT NULL
  );
  CREATE INDEX ON cityvizor_auth."rateLimit" ("lastRequest");

  ALTER TABLE app.users
    ADD COLUMN auth_user_id text UNIQUE REFERENCES cityvizor_auth."user"(id) ON DELETE SET NULL,
    ADD COLUMN disabled_at timestamptz;

  CREATE TABLE cityvizor_auth."twoFactor" (
    id text PRIMARY KEY,
    secret text NOT NULL,
    "backupCodes" text NOT NULL,
    "userId" text NOT NULL UNIQUE REFERENCES cityvizor_auth."user"(id) ON DELETE CASCADE,
    verified boolean DEFAULT true,
    "failedVerificationCount" integer DEFAULT 0,
    "lockedUntil" timestamptz
  );
  CREATE INDEX ON cityvizor_auth."twoFactor" (secret);
  CREATE TABLE cityvizor_auth.pending_totp_rotation (
    user_id text PRIMARY KEY REFERENCES cityvizor_auth."user"(id) ON DELETE CASCADE,
    session_id text NOT NULL REFERENCES cityvizor_auth.session(id) ON DELETE CASCADE,
    secret text NOT NULL,
    expires_at timestamptz NOT NULL,
    attempts integer NOT NULL DEFAULT 0
  );

  -- Better Auth stores the identity ID as the value of a pending MFA challenge.
  CREATE INDEX ON cityvizor_auth.verification (value);

  CREATE TABLE cityvizor_auth.invitation (
    id uuid PRIMARY KEY,
    user_id integer NOT NULL,
    issued_by integer NOT NULL,
    target_role text NOT NULL CHECK (target_role IN ('admin', 'profile-admin')),
    email text NOT NULL,
    token_digest text NOT NULL UNIQUE,
    issued_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL,
    accepted_at timestamptz,
    revoked_at timestamptz,
    revoked_by integer,
    delivery_status text NOT NULL DEFAULT 'pending'
      CHECK (delivery_status IN ('pending', 'sent', 'failed')),
    recovery_version integer
  );
  CREATE INDEX ON cityvizor_auth.invitation (user_id, issued_at DESC);
  CREATE UNIQUE INDEX invitation_open_user ON cityvizor_auth.invitation (user_id)
    WHERE accepted_at IS NULL AND revoked_at IS NULL;
  CREATE UNIQUE INDEX invitation_open_email ON cityvizor_auth.invitation (email)
    WHERE accepted_at IS NULL AND revoked_at IS NULL;

  CREATE TABLE cityvizor_auth.invitation_limit (
    key text PRIMARY KEY,
    window_start timestamptz NOT NULL,
    attempts integer NOT NULL
  );
  CREATE INDEX ON cityvizor_auth.invitation_limit (window_start);

  CREATE FUNCTION cityvizor_auth.delete_identity() RETURNS trigger
  LANGUAGE plpgsql AS $$
  BEGIN
    DELETE FROM cityvizor_auth."user" WHERE id = OLD.auth_user_id;
    RETURN OLD;
  END
  $$;
  CREATE TRIGGER delete_auth_identity AFTER DELETE ON app.users
    FOR EACH ROW WHEN (OLD.auth_user_id IS NOT NULL)
    EXECUTE FUNCTION cityvizor_auth.delete_identity();

  CREATE FUNCTION cityvizor_auth.revoke_deleted_user_invitations() RETURNS trigger
  LANGUAGE plpgsql AS $$
  BEGIN
    UPDATE cityvizor_auth.invitation SET revoked_at = clock_timestamp()
      WHERE user_id = OLD.id AND accepted_at IS NULL AND revoked_at IS NULL;
    RETURN OLD;
  END
  $$;
  CREATE TRIGGER revoke_deleted_user_invitations AFTER DELETE ON app.users
    FOR EACH ROW EXECUTE FUNCTION cityvizor_auth.revoke_deleted_user_invitations();

  CREATE FUNCTION cityvizor_auth.invalidate_credential_challenges() RETURNS trigger
  LANGUAGE plpgsql AS $$
  BEGIN
    DELETE FROM cityvizor_auth.session WHERE "userId" = NEW."userId";
    DELETE FROM cityvizor_auth.verification WHERE value = NEW."userId";
    RETURN NEW;
  END
  $$;
  CREATE TRIGGER invalidate_credential_challenges
    AFTER UPDATE OF password ON cityvizor_auth.account
    FOR EACH ROW WHEN (NEW."providerId" = 'credential' AND OLD.password IS DISTINCT FROM NEW.password)
    EXECUTE FUNCTION cityvizor_auth.invalidate_credential_challenges();

  CREATE FUNCTION cityvizor_auth.record_last_login() RETURNS trigger
  LANGUAGE plpgsql AS $$
  BEGIN
    UPDATE app.users SET last_login = GREATEST(last_login, NEW."createdAt")
      FROM cityvizor_auth."user" AS auth_user
      WHERE auth_user_id = NEW."userId" AND auth_user.id = auth_user_id
        AND NOT auth_user."twoFactorEnabled";
    RETURN NEW;
  END
  $$;
  CREATE TRIGGER record_last_login BEFORE INSERT ON cityvizor_auth.session
    FOR EACH ROW EXECUTE FUNCTION cityvizor_auth.record_last_login();

  CREATE FUNCTION cityvizor_auth.try_identity_lock(identity_id text) RETURNS boolean
  LANGUAGE sql AS $$
    SELECT pg_try_advisory_xact_lock(hashtextextended('cityvizor:two-factor:' || identity_id, 0))
  $$;

  -- Increment the version even after Angular access ended to invalidate pending recovery.
  CREATE FUNCTION cityvizor_auth.retire_angular_login() RETURNS trigger
  LANGUAGE plpgsql AS $$
  DECLARE identity_id text;
  BEGIN
    IF TG_TABLE_NAME = 'account' THEN identity_id := NEW."userId";
    ELSE identity_id := NEW.id; END IF;
    UPDATE app.users SET password = NULL, access_version = access_version + 1
      WHERE auth_user_id = identity_id;
    RETURN NEW;
  END
  $$;
  CREATE TRIGGER retire_after_password_change
    AFTER UPDATE OF password ON cityvizor_auth.account
    FOR EACH ROW WHEN (NEW."providerId" = 'credential' AND OLD.password IS DISTINCT FROM NEW.password)
    EXECUTE FUNCTION cityvizor_auth.retire_angular_login();
  CREATE TRIGGER retire_after_mfa
    AFTER UPDATE OF "twoFactorEnabled" ON cityvizor_auth."user"
    FOR EACH ROW WHEN (NEW."twoFactorEnabled" AND NOT OLD."twoFactorEnabled")
    EXECUTE FUNCTION cityvizor_auth.retire_angular_login();

  CREATE FUNCTION cityvizor_auth.revoke_stale_recovery() RETURNS trigger
  LANGUAGE plpgsql AS $$
  BEGIN
    UPDATE cityvizor_auth.invitation SET revoked_at = clock_timestamp()
      WHERE user_id = NEW.id AND recovery_version <> NEW.access_version
        AND accepted_at IS NULL AND revoked_at IS NULL;
    RETURN NEW;
  END
  $$;
  CREATE TRIGGER revoke_stale_recovery AFTER UPDATE OF access_version ON app.users
    FOR EACH ROW WHEN (OLD.access_version IS DISTINCT FROM NEW.access_version)
    EXECUTE FUNCTION cityvizor_auth.revoke_stale_recovery();
`);

exports.down = knex =>
  knex.raw(`
  DROP TRIGGER revoke_stale_recovery ON app.users;
  DROP TRIGGER revoke_deleted_user_invitations ON app.users;
  DROP TRIGGER delete_auth_identity ON app.users;
  ALTER TABLE app.users DROP COLUMN disabled_at, DROP COLUMN auth_user_id;

  DROP TABLE cityvizor_auth.invitation_limit, cityvizor_auth.invitation,
    cityvizor_auth.pending_totp_rotation, cityvizor_auth."twoFactor",
    cityvizor_auth.recovery_email, cityvizor_auth.session, cityvizor_auth.account,
    cityvizor_auth.verification, cityvizor_auth."rateLimit", cityvizor_auth."user";

  DROP FUNCTION cityvizor_auth.revoke_stale_recovery();
  DROP FUNCTION cityvizor_auth.retire_angular_login();
  DROP FUNCTION cityvizor_auth.try_identity_lock(text);
  DROP FUNCTION cityvizor_auth.record_last_login();
  DROP FUNCTION cityvizor_auth.invalidate_credential_challenges();
  DROP FUNCTION cityvizor_auth.revoke_deleted_user_invitations();
  DROP FUNCTION cityvizor_auth.delete_identity();
  DROP SCHEMA cityvizor_auth;
`);
