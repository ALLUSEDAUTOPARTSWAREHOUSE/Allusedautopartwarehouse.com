CREATE TABLE IF NOT EXISTS public.marketing_ledger (
  id TEXT PRIMARY KEY,
  fingerprint TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  actor_email TEXT NOT NULL,
  actor_name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('investment','expense')),
  amount_micros BIGINT NOT NULL CHECK(amount_micros > 0),
  currency TEXT NOT NULL CHECK(currency IN ('USD','INR','EUR','GBP','CAD','AUD')),
  occurred_on DATE NOT NULL,
  platform TEXT NOT NULL CHECK(platform IN ('general','google_ads','meta_ads','justcall','resend')),
  category TEXT NOT NULL CHECK(category IN ('advertising','inventory','shipping','software','payroll','other')),
  description TEXT NOT NULL,
  reference TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS marketing_ledger_period_idx ON public.marketing_ledger(occurred_on DESC,created_at DESC,id);
CREATE TABLE IF NOT EXISTS public.marketing_spend_daily (
  platform TEXT NOT NULL CHECK(platform IN ('google_ads','meta_ads')),
  account_id TEXT NOT NULL,
  day DATE NOT NULL,
  currency TEXT NOT NULL CHECK(currency IN ('USD','INR','EUR','GBP','CAD','AUD')),
  amount_micros BIGINT NOT NULL CHECK(amount_micros >= 0),
  time_zone TEXT NOT NULL,
  synced_at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY(platform,account_id,day)
);
CREATE INDEX IF NOT EXISTS marketing_spend_period_idx ON public.marketing_spend_daily(day,platform);
-- Keep freshness evidence even when a complete report contains no daily rows.
-- Otherwise an older concurrent report could reintroduce spend after that sync.
CREATE TABLE IF NOT EXISTS public.marketing_spend_sync_windows (
  platform TEXT NOT NULL CHECK(platform IN ('google_ads','meta_ads')),
  account_id TEXT NOT NULL,
  from_day DATE NOT NULL,
  to_day DATE NOT NULL,
  checked_at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY(platform,account_id,from_day,to_day),
  CHECK(from_day<=to_day)
);
CREATE TABLE IF NOT EXISTS public.marketing_sync_settings (
  platform TEXT PRIMARY KEY CHECK(platform IN ('google_ads','meta_ads')),
  auto_sync BOOLEAN NOT NULL DEFAULT FALSE,
  last_sync_at TIMESTAMPTZ,
  last_sync_status TEXT,
  last_sync_message TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
INSERT INTO public.marketing_sync_settings(platform) VALUES('google_ads'),('meta_ads') ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS public.marketing_budget_proposals (
  id TEXT PRIMARY KEY,
  request_fingerprint TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  actor_email TEXT NOT NULL,
  platform TEXT NOT NULL CHECK(platform IN ('google_ads','meta_ads')),
  account_id TEXT NOT NULL,
  target_id TEXT NOT NULL,
  target JSONB NOT NULL CHECK(jsonb_typeof(target)='object'),
  target_fingerprint TEXT NOT NULL,
  requested_micros BIGINT NOT NULL CHECK(requested_micros > 0),
  status TEXT NOT NULL CHECK(status IN ('pending','executing','completed','denied','expired','stale','failed','unknown')),
  result TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
-- An uncertain write blocks another automatic write to this exact provider budget.
CREATE UNIQUE INDEX IF NOT EXISTS marketing_budget_inflight_idx
  ON public.marketing_budget_proposals(platform,account_id,target_id) WHERE status IN ('executing','unknown');
CREATE INDEX IF NOT EXISTS marketing_budget_created_idx ON public.marketing_budget_proposals(created_at DESC,id);
CREATE TABLE IF NOT EXISTS public.marketing_audit_events (
  id TEXT PRIMARY KEY,
  actor_id TEXT NOT NULL,
  actor_email TEXT NOT NULL,
  action TEXT NOT NULL,
  target_id TEXT NOT NULL,
  detail JSONB NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS marketing_audit_target_idx ON public.marketing_audit_events(target_id,created_at);
