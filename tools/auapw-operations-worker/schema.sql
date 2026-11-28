CREATE TABLE IF NOT EXISTS events (
 id TEXT PRIMARY KEY,
 actor_id TEXT NOT NULL DEFAULT '',
 actor_name TEXT NOT NULL DEFAULT '',
 actor_role TEXT NOT NULL DEFAULT '',
 action TEXT NOT NULL,
 module TEXT NOT NULL DEFAULT '',
 record_id TEXT NOT NULL DEFAULT '',
 outcome TEXT NOT NULL DEFAULT '',
 detail TEXT NOT NULL DEFAULT '',
 duration_ms INTEGER,
 created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS events_by_record ON events(module,record_id,created_at DESC);
CREATE INDEX IF NOT EXISTS events_by_actor ON events(actor_id,created_at DESC);
CREATE INDEX IF NOT EXISTS events_by_time ON events(created_at DESC);
CREATE INDEX IF NOT EXISTS events_by_action ON events(action,created_at DESC);
CREATE TABLE IF NOT EXISTS record_state (
 module TEXT NOT NULL,
 record_id TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'unreviewed',
 assigned_to TEXT NOT NULL DEFAULT '',
 assigned_name TEXT NOT NULL DEFAULT '',
 updated_by TEXT NOT NULL DEFAULT '',
 updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
 PRIMARY KEY(module,record_id)
);
CREATE INDEX IF NOT EXISTS state_by_assignee ON record_state(assigned_to,status);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY,value TEXT NOT NULL,updated_by TEXT NOT NULL DEFAULT '',updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')));
INSERT OR IGNORE INTO settings(key,value) VALUES('automation','{"enabled":true,"onOpen":true,"maxPerRun":5,"maxPerDay":200,"intervalMinutes":15,"externalActions":false}');
INSERT OR IGNORE INTO settings(key,value) VALUES('measurementStartedAt',strftime('%Y-%m-%dT%H:%M:%fZ','now'));
CREATE TABLE IF NOT EXISTS scans (team TEXT PRIMARY KEY,cursor TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS deploy_checks(id TEXT PRIMARY KEY,status TEXT NOT NULL,details TEXT NOT NULL,created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')));
