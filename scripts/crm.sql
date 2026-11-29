-- CRM stores only manual contacts and operational work. Existing leads and
-- orders remain in their original commerce tables and are read in place.
CREATE TABLE IF NOT EXISTS public.crm_contacts (
  id UUID PRIMARY KEY,
  contact_key TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  email TEXT,
  phone TEXT,
  company TEXT,
  created_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS public.crm_contact_assignments (
  contact_key TEXT PRIMARY KEY,
  staff_id TEXT NOT NULL,
  updated_by TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS public.crm_tasks (
  id UUID PRIMARY KEY,
  contact_key TEXT NOT NULL,
  title TEXT NOT NULL CHECK(length(title) BETWEEN 3 AND 200),
  status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','in_progress','completed','cancelled')),
  owner_staff_id TEXT NOT NULL,
  due_at TIMESTAMPTZ,
  source_type TEXT CHECK(source_type IN ('order','quote')),
  source_id TEXT,
  created_by TEXT NOT NULL,
  updated_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ,
  CHECK((source_type IS NULL) = (source_id IS NULL))
);
CREATE INDEX IF NOT EXISTS crm_tasks_contact_idx ON public.crm_tasks(contact_key,created_at DESC);
CREATE INDEX IF NOT EXISTS crm_tasks_owner_status_idx ON public.crm_tasks(owner_staff_id,status,due_at);
CREATE TABLE IF NOT EXISTS public.crm_notes (
  id UUID PRIMARY KEY,
  contact_key TEXT NOT NULL,
  body TEXT NOT NULL CHECK(length(body) BETWEEN 1 AND 4000),
  author_id TEXT NOT NULL,
  author_name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS crm_notes_contact_idx ON public.crm_notes(contact_key,created_at DESC);
CREATE TABLE IF NOT EXISTS public.crm_events (
  id UUID PRIMARY KEY,
  actor_id TEXT NOT NULL,
  actor_name TEXT NOT NULL,
  action TEXT NOT NULL,
  contact_key TEXT NOT NULL,
  entity_id TEXT,
  detail JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS crm_events_contact_idx ON public.crm_events(contact_key,created_at DESC);
