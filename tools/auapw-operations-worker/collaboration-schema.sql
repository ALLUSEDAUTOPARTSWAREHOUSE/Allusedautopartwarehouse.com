-- Record-bound internal coordination and declared marketing attribution. OPS only.
CREATE TABLE IF NOT EXISTS ops_department_config (
 id INTEGER PRIMARY KEY CHECK(id=1),
 revision INTEGER NOT NULL DEFAULT 0 CHECK(revision>=0),
 last_request_id TEXT NOT NULL DEFAULT '',
 updated_by TEXT NOT NULL DEFAULT '',
 updated_at TEXT NOT NULL,
 last_sequence INTEGER NOT NULL DEFAULT 0 CHECK(last_sequence>=0)
);
INSERT OR IGNORE INTO ops_department_config(id,updated_at) VALUES(1,strftime('%Y-%m-%dT%H:%M:%fZ','now'));
CREATE TABLE IF NOT EXISTS ops_department_members (
 user_id TEXT NOT NULL,
 department TEXT NOT NULL CHECK(department IN ('buying','support')),
 last_assigned_sequence INTEGER NOT NULL DEFAULT 0 CHECK(last_assigned_sequence>=0),
 updated_by TEXT NOT NULL,
 updated_at TEXT NOT NULL,
 PRIMARY KEY(user_id,department)
);
CREATE TABLE IF NOT EXISTS ops_deal_handoffs (
 id TEXT PRIMARY KEY,
 module TEXT NOT NULL CHECK(module IN ('leads','orders')),
 record_id TEXT NOT NULL,
 department TEXT NOT NULL CHECK(department IN ('buying','support')),
 status TEXT NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','in_progress','completed')),
 assigned_to TEXT NOT NULL DEFAULT '',
 assigned_name TEXT NOT NULL DEFAULT '',
 revision INTEGER NOT NULL CHECK(revision>=1),
 last_request_id TEXT NOT NULL,
 created_by TEXT NOT NULL,
 created_at TEXT NOT NULL,
 updated_at TEXT NOT NULL,
 UNIQUE(module,record_id,department)
);
CREATE INDEX IF NOT EXISTS ops_handoffs_by_queue ON ops_deal_handoffs(department,status,assigned_to,created_at);
CREATE INDEX IF NOT EXISTS ops_handoffs_by_owner ON ops_deal_handoffs(assigned_to,status);
CREATE TABLE IF NOT EXISTS ops_record_attribution (
 module TEXT NOT NULL CHECK(module IN ('leads','orders')),
 record_id TEXT NOT NULL,
 platform TEXT NOT NULL CHECK(platform IN ('unknown','google_ads','google_organic','facebook','instagram','tiktok','bing','email','justcall','referral','website','other')),
 campaign TEXT NOT NULL DEFAULT '' CHECK(length(campaign)<=120),
 medium TEXT NOT NULL DEFAULT '' CHECK(length(medium)<=80),
 revision INTEGER NOT NULL CHECK(revision>=1),
 last_request_id TEXT NOT NULL,
 updated_by TEXT NOT NULL,
 updated_at TEXT NOT NULL,
 PRIMARY KEY(module,record_id)
);
CREATE TABLE IF NOT EXISTS ops_record_messages (
 id TEXT PRIMARY KEY,
 module TEXT NOT NULL CHECK(module IN ('leads','orders')),
 record_id TEXT NOT NULL,
 actor_id TEXT NOT NULL,
 actor_name TEXT NOT NULL,
 actor_role TEXT NOT NULL,
 body TEXT NOT NULL CHECK(length(body) BETWEEN 1 AND 2000),
 request_id TEXT NOT NULL UNIQUE,
 created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ops_record_messages_by_record ON ops_record_messages(module,record_id,created_at,id);
CREATE TABLE IF NOT EXISTS ops_collaboration_requests (
 request_id TEXT PRIMARY KEY,
 actor_id TEXT NOT NULL,
 kind TEXT NOT NULL CHECK(kind IN ('close_deal','attribution','message','handoff','departments')),
 module TEXT NOT NULL DEFAULT '',
 record_id TEXT NOT NULL DEFAULT '',
 payload_hash TEXT NOT NULL CHECK(length(payload_hash)=64),
 response_json TEXT NOT NULL CHECK(json_valid(response_json)),
 created_at TEXT NOT NULL
);
