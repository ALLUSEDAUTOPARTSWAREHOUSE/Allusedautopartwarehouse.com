-- Additive operations-only configuration and audit. Never changes staging data.
CREATE TABLE IF NOT EXISTS ops_review_connections (
  provider TEXT PRIMARY KEY CHECK (provider IN ('google','trustpilot','bbb')),
  revision TEXT NOT NULL,
  config_json TEXT NOT NULL CHECK (json_valid(config_json)),
  updated_at TEXT NOT NULL,
  updated_by TEXT NOT NULL,
  last_checked_at TEXT,
  last_success_at TEXT,
  last_state TEXT,
  last_message TEXT
);
CREATE TABLE IF NOT EXISTS ops_review_events (
  id TEXT PRIMARY KEY,
  provider TEXT NOT NULL CHECK (provider IN ('google','trustpilot','bbb')),
  actor_id TEXT NOT NULL,
  actor_name TEXT NOT NULL,
  actor_email TEXT NOT NULL,
  actor_role TEXT NOT NULL,
  payload_hash TEXT NOT NULL,
  previous_version TEXT,
  next_version TEXT NOT NULL,
  response_json TEXT NOT NULL CHECK (json_valid(response_json)),
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS ops_review_runs (
  id TEXT PRIMARY KEY,
  provider TEXT NOT NULL CHECK (provider IN ('google','trustpilot','bbb')),
  actor_id TEXT NOT NULL,
  actor_name TEXT NOT NULL,
  actor_email TEXT NOT NULL,
  actor_role TEXT NOT NULL,
  payload_hash TEXT NOT NULL,
  config_revision TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('running','completed','failed','blocked','stale','unknown')),
  message TEXT,
  error_code TEXT,
  started_at TEXT NOT NULL,
  completed_at TEXT,
  lease_until TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS ops_review_one_running ON ops_review_runs(provider) WHERE status='running';
CREATE INDEX IF NOT EXISTS ops_review_runs_time ON ops_review_runs(started_at);
CREATE TABLE IF NOT EXISTS ops_review_cache (
  provider TEXT PRIMARY KEY CHECK (provider='trustpilot'),
  config_revision TEXT NOT NULL,
  payload_json TEXT NOT NULL CHECK (json_valid(payload_json)),
  fetched_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
-- No table stores Google review content, author profiles, ratings or provider totals.
