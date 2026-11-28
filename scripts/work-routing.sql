-- Reviewed migration only. Requires existing staff, credential, lead, order and
-- live-chat tables. No existing assignments or customer records are rewritten.
CREATE TABLE IF NOT EXISTS public.staff_work_presence (
  staff_id TEXT PRIMARY KEY,
  availability TEXT NOT NULL DEFAULT 'away' CHECK (availability IN ('available','away')),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS public.staff_presence_tabs (
  staff_id TEXT NOT NULL,
  tab_id TEXT NOT NULL,
  sequence BIGINT NOT NULL CHECK(sequence>=-1),
  visible BOOLEAN NOT NULL DEFAULT FALSE,
  last_seen_at TIMESTAMPTZ NOT NULL,
  last_interaction_at TIMESTAMPTZ,
  session_version INTEGER NOT NULL,
  session_expires_at TIMESTAMPTZ NOT NULL,
  staff_role TEXT NOT NULL,
  staff_email TEXT NOT NULL,
  PRIMARY KEY(staff_id,tab_id)
);
CREATE INDEX IF NOT EXISTS staff_presence_tabs_seen_idx ON public.staff_presence_tabs(staff_id,last_seen_at);
CREATE TABLE IF NOT EXISTS public.work_routing_settings (
  id INTEGER PRIMARY KEY CHECK(id=1),
  enabled BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
INSERT INTO public.work_routing_settings(id,enabled) VALUES(1,FALSE) ON CONFLICT(id) DO NOTHING;
CREATE TABLE IF NOT EXISTS public.followup_assignments (
  record_type TEXT NOT NULL CHECK(record_type IN ('order','quote')),
  record_id TEXT NOT NULL,
  staff_id TEXT NOT NULL,
  assigned_by_email TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY(record_type,record_id)
);
CREATE INDEX IF NOT EXISTS followup_assignments_staff_idx ON public.followup_assignments(staff_id,record_type);
CREATE TABLE IF NOT EXISTS public.chat_assignments (
  conversation_id TEXT PRIMARY KEY,
  staff_id TEXT NOT NULL,
  assigned_by_email TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS chat_assignments_staff_idx ON public.chat_assignments(staff_id);
CREATE TABLE IF NOT EXISTS public.work_routing_events (
  id TEXT PRIMARY KEY,
  actor_id TEXT NOT NULL,
  actor_name TEXT NOT NULL,
  actor_role TEXT NOT NULL,
  action TEXT NOT NULL,
  record_type TEXT,
  record_id TEXT,
  staff_id TEXT,
  outcome TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS work_routing_events_recent_idx ON public.work_routing_events(created_at DESC,id);
CREATE TABLE IF NOT EXISTS public.staff_chat_reply_receipts (
  request_id TEXT PRIMARY KEY,
  staff_id TEXT NOT NULL,
  conversation_id TEXT NOT NULL,
  body_hash TEXT NOT NULL,
  message_id TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE public.chat_messages ADD COLUMN IF NOT EXISTS is_bot BOOLEAN NOT NULL DEFAULT FALSE;
