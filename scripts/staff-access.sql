-- Existing staff directory provisioning must already have created staff_members.
-- All existing profiles receive limited access unless an explicit access_level
-- value was previously stored. No profile is automatically promoted.
ALTER TABLE public.staff_members ADD COLUMN IF NOT EXISTS access_level TEXT DEFAULT 'limited';
UPDATE public.staff_members SET access_level='limited' WHERE access_level IS NULL;
ALTER TABLE public.staff_members ALTER COLUMN access_level SET DEFAULT 'limited';
ALTER TABLE public.staff_members ALTER COLUMN access_level SET NOT NULL;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='staff_members_access_level_check' AND conrelid='public.staff_members'::regclass) THEN
    ALTER TABLE public.staff_members ADD CONSTRAINT staff_members_access_level_check CHECK(access_level IN ('limited','all'));
  END IF;
END $$;

-- Duplicate existing normalized emails stop this migration for manual review;
-- this migration never deletes or merges staff records to force uniqueness.
CREATE UNIQUE INDEX IF NOT EXISTS staff_members_email_normalized_key ON public.staff_members(lower(trim(email)));
CREATE INDEX IF NOT EXISTS staff_members_access_level_idx ON public.staff_members(access_level,status);

CREATE TABLE IF NOT EXISTS public.staff_credentials (
  staff_id TEXT PRIMARY KEY,
  password_hash TEXT NOT NULL,
  session_version INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS public.staff_invites (
  id BIGSERIAL PRIMARY KEY,
  staff_id TEXT NOT NULL,
  token_hash TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  consumed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS staff_invites_staff_idx ON public.staff_invites(staff_id,created_at DESC);

-- Delivery acceptance and completed account setup are separate evidence.
-- Raw invitation tokens are never stored. Existing consumed links are NOT
-- retroactively labelled accepted, because they may have been revoked.
ALTER TABLE public.staff_invites ADD COLUMN IF NOT EXISTS accepted_at TIMESTAMPTZ;
ALTER TABLE public.staff_invites ADD COLUMN IF NOT EXISTS request_id UUID;
ALTER TABLE public.staff_invites ADD COLUMN IF NOT EXISTS requested_by TEXT;
ALTER TABLE public.staff_invites ADD COLUMN IF NOT EXISTS request_hash TEXT;
ALTER TABLE public.staff_invites ADD COLUMN IF NOT EXISTS delivery_state TEXT;
ALTER TABLE public.staff_invites ADD COLUMN IF NOT EXISTS delivery_recorded_at TIMESTAMPTZ;
ALTER TABLE public.staff_invites ADD COLUMN IF NOT EXISTS provider_id TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS staff_invites_request_key ON public.staff_invites(request_id) WHERE request_id IS NOT NULL;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='staff_invites_delivery_state_check' AND conrelid='public.staff_invites'::regclass) THEN
    ALTER TABLE public.staff_invites ADD CONSTRAINT staff_invites_delivery_state_check CHECK(delivery_state IN ('sending','accepted','not_attempted','rejected','unknown'));
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS public.staff_access_events (
  id UUID PRIMARY KEY,
  actor_id TEXT NOT NULL,
  actor_email TEXT NOT NULL,
  actor_name TEXT NOT NULL,
  actor_source TEXT NOT NULL CHECK(actor_source IN ('owner','staff')),
  staff_id TEXT NOT NULL,
  action TEXT NOT NULL,
  previous_state JSONB,
  next_state JSONB,
  changed_fields JSONB NOT NULL DEFAULT '[]'::jsonb,
  command_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS staff_access_events_staff_idx ON public.staff_access_events(staff_id,created_at DESC);
CREATE INDEX IF NOT EXISTS staff_access_events_actor_idx ON public.staff_access_events(actor_id,created_at DESC);

-- Email-first provisioning commits the profile and this actor-bound receipt in
-- one transaction. Invitation delivery happens after commit with its own fixed
-- idempotency UUID. No password, invitation token, or email body is stored here.
CREATE TABLE IF NOT EXISTS public.staff_provisioning_requests (
  id UUID PRIMARY KEY,
  actor_id TEXT NOT NULL,
  payload_hash TEXT NOT NULL,
  staff_id TEXT NOT NULL,
  profile_fingerprint TEXT NOT NULL,
  profile_updated_at TEXT NOT NULL,
  name_provisional BOOLEAN NOT NULL,
  invitation_request_id UUID NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS staff_provisioning_actor_idx ON public.staff_provisioning_requests(actor_id,created_at DESC);
