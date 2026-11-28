-- Native CRM matching metadata only. No source records are copied, deleted,
-- renamed, imported, assigned, or marked test by this migration.
CREATE TABLE IF NOT EXISTS public.crm_record_classifications (
  record_type TEXT NOT NULL CHECK(record_type IN ('order','quote','contact','chat','case')),
  record_id TEXT NOT NULL,
  is_test BOOLEAN,
  reason TEXT NOT NULL DEFAULT '',
  version INTEGER NOT NULL DEFAULT 1 CHECK(version > 0),
  updated_by TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY(record_type,record_id)
);
CREATE INDEX IF NOT EXISTS crm_classification_scope_idx ON public.crm_record_classifications(is_test,record_type,record_id);

CREATE TABLE IF NOT EXISTS public.crm_sync_records (
  record_type TEXT NOT NULL CHECK(record_type IN ('order','quote','contact','chat','case')),
  record_id TEXT NOT NULL,
  source_fingerprint TEXT NOT NULL,
  match_fingerprint TEXT NOT NULL,
  contact_key TEXT NOT NULL,
  related_order_id TEXT,
  match_status TEXT NOT NULL CHECK(match_status IN ('linked','standalone','ambiguous')),
  match_method TEXT NOT NULL CHECK(match_method IN ('exact_email','exact_phone','authoritative_order','manual_review','standalone')),
  reason_codes JSONB NOT NULL DEFAULT '[]'::jsonb,
  reviewed BOOLEAN NOT NULL DEFAULT FALSE,
  version INTEGER NOT NULL DEFAULT 1 CHECK(version > 0),
  updated_by TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY(record_type,record_id)
);
CREATE INDEX IF NOT EXISTS crm_sync_contact_idx ON public.crm_sync_records(contact_key,record_type,record_id);

CREATE TABLE IF NOT EXISTS public.crm_sync_runs (
  id UUID PRIMARY KEY,
  request_id UUID NOT NULL UNIQUE,
  actor_id TEXT NOT NULL, actor_name TEXT NOT NULL,
  processed INTEGER NOT NULL, linked INTEGER NOT NULL, ambiguous INTEGER NOT NULL,
  standalone INTEGER NOT NULL, remaining INTEGER NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS public.crm_sync_requests (
  id UUID PRIMARY KEY, actor_id TEXT NOT NULL, payload_hash TEXT NOT NULL,
  receipt_json JSONB NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS public.crm_sync_events (
  id UUID PRIMARY KEY, request_id UUID NOT NULL,
  actor_id TEXT NOT NULL, actor_name TEXT NOT NULL,
  action TEXT NOT NULL, record_type TEXT, record_id TEXT,
  detail JSONB NOT NULL DEFAULT '{}'::jsonb, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS crm_sync_events_record_idx ON public.crm_sync_events(record_type,record_id,created_at DESC,id);
CREATE INDEX IF NOT EXISTS crm_sync_events_recent_idx ON public.crm_sync_events(created_at DESC,id);
