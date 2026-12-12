-- JustCall call history copied into the CRM. Apply after scripts/crm.sql.
-- Rows are read from the JustCall API on request and keyed by JustCall's own
-- call ID, so syncing again updates a call instead of duplicating it. Call
-- notes, recordings and transcripts are not stored.
CREATE TABLE IF NOT EXISTS public.crm_justcall_calls (
  justcall_call_id TEXT PRIMARY KEY CHECK(justcall_call_id ~ '^[1-9][0-9]{0,19}$'),
  contact_key TEXT NOT NULL,
  contact_number TEXT NOT NULL CHECK(contact_number ~ '^[1-9][0-9]{10,14}$'),
  direction TEXT CHECK(direction IN ('incoming','outgoing')),
  call_type TEXT CHECK(length(call_type) <= 80),
  disposition TEXT CHECK(length(disposition) <= 200),
  agent_name TEXT CHECK(length(agent_name) <= 120),
  agent_email TEXT CHECK(length(agent_email) <= 254),
  line_number TEXT CHECK(length(line_number) <= 40),
  called_at TIMESTAMPTZ,
  duration_seconds INTEGER CHECK(duration_seconds >= 0),
  first_synced_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_synced_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  synced_by TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS crm_justcall_calls_contact_idx ON public.crm_justcall_calls(contact_key,called_at DESC);
