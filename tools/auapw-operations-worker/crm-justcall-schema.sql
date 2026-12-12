-- JustCall call history for leads and orders (CRM-07), in OPS only.
-- Additive: apply after crm-schema.sql. The Worker reads JustCall with the
-- JUSTCALL_API_KEY and JUSTCALL_API_SECRET secrets and copies calls here on
-- request. Call notes, recordings and transcripts are not stored, and nothing
-- here places calls, messages customers or changes source records.
CREATE TABLE IF NOT EXISTS ops_crm_justcall_calls (
  module TEXT NOT NULL CHECK (module IN ('leads','orders')),
  record_id TEXT NOT NULL,
  call_id TEXT NOT NULL CHECK (length(call_id) BETWEEN 1 AND 20 AND call_id NOT GLOB '*[^0-9]*'),
  contact_number TEXT NOT NULL CHECK (length(contact_number) BETWEEN 11 AND 15 AND contact_number NOT GLOB '*[^0-9]*'),
  direction TEXT CHECK (direction IN ('incoming','outgoing')),
  call_type TEXT CHECK (length(call_type) <= 80),
  disposition TEXT CHECK (length(disposition) <= 200),
  agent_name TEXT CHECK (length(agent_name) <= 120),
  agent_email TEXT CHECK (length(agent_email) <= 254),
  line_number TEXT CHECK (length(line_number) <= 40),
  called_at TEXT,
  duration_seconds INTEGER CHECK (duration_seconds >= 0),
  first_synced_at TEXT NOT NULL,
  last_synced_at TEXT NOT NULL,
  synced_by TEXT NOT NULL,
  PRIMARY KEY (module,record_id,call_id)
);
CREATE INDEX IF NOT EXISTS ops_crm_justcall_calls_by_record ON ops_crm_justcall_calls(module,record_id,called_at DESC);
