-- CRM tags, call dispositions, callback scheduling and follow-up history, in OPS only.
-- Additive: apply after crm-schema.sql and before deploying the Worker build that reads it.
-- No provider credentials, customer sends, source changes or automatic actions.
CREATE TABLE IF NOT EXISTS ops_crm_tags (
  id TEXT PRIMARY KEY,
  label TEXT NOT NULL CHECK (length(label) BETWEEN 1 AND 40),
  label_key TEXT NOT NULL UNIQUE CHECK (length(label_key) BETWEEN 1 AND 40),
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS ops_crm_record_tags (
  module TEXT NOT NULL CHECK (module IN ('leads','orders')),
  record_id TEXT NOT NULL,
  tag_id TEXT NOT NULL REFERENCES ops_crm_tags(id),
  added_by TEXT NOT NULL,
  added_at TEXT NOT NULL,
  last_request_id TEXT NOT NULL,
  PRIMARY KEY (module,record_id,tag_id)
);
CREATE INDEX IF NOT EXISTS ops_crm_record_tags_by_tag ON ops_crm_record_tags(tag_id,module,record_id);

CREATE TABLE IF NOT EXISTS ops_crm_tag_history (
  id TEXT PRIMARY KEY,
  module TEXT NOT NULL CHECK (module IN ('leads','orders')),
  record_id TEXT NOT NULL,
  tag_id TEXT NOT NULL,
  tag_label TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('added','removed')),
  actor_id TEXT NOT NULL,
  actor_name TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ops_crm_tag_history_by_record ON ops_crm_tag_history(module,record_id,created_at DESC);

CREATE TABLE IF NOT EXISTS ops_crm_calls (
  id TEXT PRIMARY KEY,
  request_id TEXT NOT NULL UNIQUE,
  module TEXT NOT NULL CHECK (module IN ('leads','orders')),
  record_id TEXT NOT NULL,
  disposition TEXT NOT NULL CHECK (disposition IN ('answered','voicemail','no_answer','callback','interested','quote','not_interested','wrong_number','closed')),
  note TEXT NOT NULL DEFAULT '' CHECK (length(note) <= 4000),
  callback_id TEXT,
  actor_id TEXT NOT NULL,
  actor_name TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ops_crm_calls_by_record ON ops_crm_calls(module,record_id,created_at DESC);
CREATE INDEX IF NOT EXISTS ops_crm_calls_by_actor ON ops_crm_calls(actor_id,created_at DESC);
CREATE INDEX IF NOT EXISTS ops_crm_calls_by_disposition ON ops_crm_calls(disposition,created_at DESC);

-- One row per follow-up change. Due dates are UTC; timezone records the zone a
-- person chose when scheduling (blank when the change did not involve one).
CREATE TABLE IF NOT EXISTS ops_crm_followup_history (
  id TEXT PRIMARY KEY,
  followup_id TEXT NOT NULL,
  module TEXT NOT NULL CHECK (module IN ('leads','orders')),
  record_id TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('created','updated','snoozed','rescheduled','completed','cancelled','reopened')),
  from_due_at TEXT,
  to_due_at TEXT NOT NULL CHECK (julianday(to_due_at) IS NOT NULL),
  from_status TEXT,
  to_status TEXT NOT NULL CHECK (to_status IN ('open','completed','cancelled')),
  timezone TEXT NOT NULL DEFAULT '' CHECK (length(timezone) <= 64),
  revision INTEGER NOT NULL CHECK (revision BETWEEN 1 AND 2147483647),
  actor_id TEXT NOT NULL,
  actor_name TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ops_crm_followup_history_by_followup ON ops_crm_followup_history(followup_id,created_at DESC);
CREATE INDEX IF NOT EXISTS ops_crm_followup_history_by_record ON ops_crm_followup_history(module,record_id,created_at DESC);

CREATE TABLE IF NOT EXISTS ops_crm_activity_requests (
  request_id TEXT PRIMARY KEY,
  actor_id TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('tag_add','tag_remove','call_log','followup_snooze','followup_reschedule')),
  entity_id TEXT NOT NULL,
  module TEXT NOT NULL,
  record_id TEXT NOT NULL,
  payload_hash TEXT NOT NULL CHECK (length(payload_hash) = 64),
  receipt_json TEXT NOT NULL CHECK (json_valid(receipt_json)),
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ops_crm_activity_requests_by_actor ON ops_crm_activity_requests(actor_id,created_at DESC);
