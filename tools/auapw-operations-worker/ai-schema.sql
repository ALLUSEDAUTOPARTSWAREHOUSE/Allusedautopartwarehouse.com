-- Isolated internal AI recommendations. No source-business tables are modified.
CREATE TABLE IF NOT EXISTS ai_jobs (
  id TEXT PRIMARY KEY,
  team TEXT NOT NULL,
  module TEXT NOT NULL,
  record_id TEXT NOT NULL,
  owner_id TEXT NOT NULL,
  owner_name TEXT NOT NULL,
  owner_role TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','running','completed','failed')),
  dedup_key TEXT NOT NULL UNIQUE,
  input_json TEXT NOT NULL,
  result_json TEXT,
  error TEXT,
  error_code TEXT,
  model TEXT NOT NULL,
  automatic INTEGER NOT NULL DEFAULT 0 CHECK(automatic IN (0,1)),
  attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 3,
  lease_token TEXT,
  lease_expires_at TEXT,
  next_attempt_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  started_at TEXT,
  finished_at TEXT,
  prompt_tokens INTEGER,
  completion_tokens INTEGER,
  total_tokens INTEGER
);
CREATE INDEX IF NOT EXISTS ai_jobs_queue_idx ON ai_jobs(status,next_attempt_at,created_at);
CREATE INDEX IF NOT EXISTS ai_jobs_record_idx ON ai_jobs(module,record_id,created_at DESC);
CREATE INDEX IF NOT EXISTS ai_jobs_team_idx ON ai_jobs(team,status,created_at DESC);
CREATE INDEX IF NOT EXISTS ai_jobs_owner_idx ON ai_jobs(owner_id,created_at DESC);
CREATE TABLE IF NOT EXISTS ai_daily_usage (
  day TEXT PRIMARY KEY,
  attempts INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
