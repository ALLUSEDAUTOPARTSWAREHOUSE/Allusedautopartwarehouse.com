-- CRM tags, call outcomes and follow-up history. Apply after scripts/crm.sql.
-- These are internal records only: nothing here calls, emails or messages a
-- customer, and source leads and orders are not changed.
CREATE TABLE IF NOT EXISTS public.crm_tags (
  id UUID PRIMARY KEY,
  label TEXT NOT NULL CHECK(length(label) BETWEEN 1 AND 40),
  label_key TEXT NOT NULL UNIQUE,
  created_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS public.crm_contact_tags (
  contact_key TEXT NOT NULL,
  tag_id UUID NOT NULL REFERENCES public.crm_tags(id),
  added_by TEXT NOT NULL,
  added_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY(contact_key,tag_id)
);
CREATE INDEX IF NOT EXISTS crm_contact_tags_tag_idx ON public.crm_contact_tags(tag_id,contact_key);
CREATE TABLE IF NOT EXISTS public.crm_tag_history (
  id UUID PRIMARY KEY,
  contact_key TEXT NOT NULL,
  tag_id UUID NOT NULL,
  tag_label TEXT NOT NULL,
  action TEXT NOT NULL CHECK(action IN ('added','removed')),
  actor_id TEXT NOT NULL,
  actor_name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS crm_tag_history_contact_idx ON public.crm_tag_history(contact_key,created_at DESC);
CREATE TABLE IF NOT EXISTS public.crm_calls (
  id UUID PRIMARY KEY,
  contact_key TEXT NOT NULL,
  disposition TEXT NOT NULL CHECK(disposition IN ('answered','voicemail','no_answer','callback','interested','quote','not_interested','wrong_number','closed')),
  note TEXT NOT NULL DEFAULT '' CHECK(length(note) <= 4000),
  callback_task_id UUID,
  actor_id TEXT NOT NULL,
  actor_name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS crm_calls_contact_idx ON public.crm_calls(contact_key,created_at DESC);
CREATE TABLE IF NOT EXISTS public.crm_task_history (
  id UUID PRIMARY KEY,
  task_id UUID NOT NULL,
  contact_key TEXT NOT NULL,
  action TEXT NOT NULL CHECK(action IN ('created','updated','snoozed','rescheduled','completed','cancelled','reopened')),
  from_due_at TIMESTAMPTZ,
  to_due_at TIMESTAMPTZ,
  from_status TEXT,
  to_status TEXT NOT NULL,
  timezone TEXT,
  actor_id TEXT NOT NULL,
  actor_name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS crm_task_history_contact_idx ON public.crm_task_history(contact_key,created_at DESC);
CREATE INDEX IF NOT EXISTS crm_task_history_task_idx ON public.crm_task_history(task_id,created_at DESC);
