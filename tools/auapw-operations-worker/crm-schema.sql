-- Internal record-bound follow-ups and personal app preferences, in OPS only.
-- No provider credentials, customer sends, source changes or automatic actions.
CREATE TABLE IF NOT EXISTS ops_crm_followups (
  id TEXT PRIMARY KEY,
  module TEXT NOT NULL CHECK (module IN ('leads','orders')),
  record_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('call','email','task')),
  title TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 160),
  note TEXT NOT NULL DEFAULT '' CHECK (length(note) <= 2000),
  due_at TEXT NOT NULL CHECK (julianday(due_at) IS NOT NULL),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','completed','cancelled')),
  revision INTEGER NOT NULL CHECK (revision BETWEEN 1 AND 2147483647),
  last_request_id TEXT NOT NULL,
  created_by TEXT NOT NULL,
  updated_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ops_crm_followups_by_status_due ON ops_crm_followups(status,due_at,id);
CREATE INDEX IF NOT EXISTS ops_crm_followups_by_record ON ops_crm_followups(module,record_id,due_at);

CREATE TABLE IF NOT EXISTS ops_communication_preferences (
  user_id TEXT PRIMARY KEY,
  schema_version INTEGER NOT NULL DEFAULT 1 CHECK (schema_version = 1),
  preferences_json TEXT NOT NULL CHECK (json_valid(preferences_json)),
  revision INTEGER NOT NULL CHECK (revision BETWEEN 1 AND 2147483647),
  last_request_id TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS ops_crm_requests (
  request_id TEXT PRIMARY KEY,
  actor_id TEXT NOT NULL,
  resource TEXT NOT NULL CHECK (resource IN ('followup','communication_settings')),
  entity_id TEXT NOT NULL,
  module TEXT NOT NULL DEFAULT '',
  record_id TEXT NOT NULL DEFAULT '',
  payload_hash TEXT NOT NULL CHECK (length(payload_hash) = 64),
  receipt_json TEXT NOT NULL CHECK (json_valid(receipt_json)),
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ops_crm_requests_by_actor ON ops_crm_requests(actor_id,created_at DESC);
