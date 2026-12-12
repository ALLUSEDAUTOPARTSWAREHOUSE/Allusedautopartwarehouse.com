CREATE TABLE IF NOT EXISTS desk_modes (
 team TEXT PRIMARY KEY, mode TEXT NOT NULL CHECK(mode IN ('manual','assisted','auto')), changed_by TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS desk_cursors (stream TEXT PRIMARY KEY, stamp TEXT NOT NULL, last_id TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS desk_work (
 id TEXT PRIMARY KEY, team TEXT NOT NULL, module TEXT NOT NULL, record_id TEXT NOT NULL,
 recipient TEXT NOT NULL, subject TEXT NOT NULL, body TEXT NOT NULL, created_at TEXT NOT NULL,
 state TEXT NOT NULL DEFAULT 'pending', provider_id TEXT, reviewed_by TEXT, claimed_at TEXT, suggested_body TEXT, agent_summary TEXT
);
CREATE INDEX IF NOT EXISTS desk_pending ON desk_work(state,created_at,id);
CREATE TABLE IF NOT EXISTS desk_reports (ends_at TEXT PRIMARY KEY, body TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS desk_bank_entries (
 reference TEXT PRIMARY KEY NOT NULL, posted_on TEXT NOT NULL, currency TEXT NOT NULL,
 amount_minor INTEGER NOT NULL, flagged INTEGER NOT NULL CHECK(flagged IN (0,1)),
 imported_by TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS desk_bank_by_day ON desk_bank_entries(posted_on,currency);
CREATE TABLE IF NOT EXISTS desk_reply_routes (
 token TEXT PRIMARY KEY, work_id TEXT UNIQUE NOT NULL REFERENCES desk_work(id)
);
CREATE TABLE IF NOT EXISTS desk_inbound (
 id TEXT PRIMARY KEY, work_id TEXT NOT NULL REFERENCES desk_work(id), message TEXT NOT NULL,
 needs_review INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS staff_messages (
 id INTEGER PRIMARY KEY, request_id TEXT NOT NULL, sender TEXT NOT NULL, sender_name TEXT NOT NULL,
 recipient TEXT NOT NULL, body TEXT NOT NULL CHECK(length(body) BETWEEN 1 AND 2000),
 created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')), UNIQUE(sender,request_id)
);
CREATE INDEX IF NOT EXISTS staff_message_threads ON staff_messages(recipient,sender,id);
