-- Opt-in availability and assignment receipts belong only in OPS.
CREATE TABLE IF NOT EXISTS ops_work_routing_config (
 id INTEGER PRIMARY KEY CHECK(id=1),
 enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1)),
 activated_at TEXT NOT NULL,
 last_sequence INTEGER NOT NULL DEFAULT 0 CHECK(last_sequence>=0)
);
-- Reapplying the migration never resets the activation boundary or rotation.
INSERT OR IGNORE INTO ops_work_routing_config(id,activated_at)
 VALUES(1,strftime('%Y-%m-%dT%H:%M:%fZ','now'));

CREATE TABLE IF NOT EXISTS ops_work_availability (
 user_id TEXT PRIMARY KEY,
 user_role TEXT NOT NULL CHECK(user_role IN ('sales','staff')),
 available INTEGER NOT NULL DEFAULT 0 CHECK(available IN (0,1)),
 revision INTEGER NOT NULL CHECK(revision BETWEEN 1 AND 2147483647),
 last_request_id TEXT NOT NULL,
 heartbeat_at TEXT,
 lease_expires_at TEXT,
 last_assigned_sequence INTEGER NOT NULL DEFAULT 0 CHECK(last_assigned_sequence>=0),
 updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ops_work_available_rotation_idx
 ON ops_work_availability(available,lease_expires_at,last_assigned_sequence,user_id);

-- Presence is independent of the explicit work-availability preference.
CREATE TABLE IF NOT EXISTS ops_staff_presence (
 user_id TEXT PRIMARY KEY,
 user_role TEXT NOT NULL CHECK(user_role IN ('sales','staff','manager','admin')),
 heartbeat_at TEXT NOT NULL,
 lease_expires_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS ops_work_availability_requests (
 request_id TEXT PRIMARY KEY,
 actor_id TEXT NOT NULL,
 actor_role TEXT NOT NULL CHECK(actor_role IN ('sales','staff')),
 payload_hash TEXT NOT NULL CHECK(length(payload_hash)=64),
 receipt_json TEXT NOT NULL CHECK(json_valid(receipt_json)),
 created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ops_work_availability_requests_actor_idx
 ON ops_work_availability_requests(actor_id,actor_role,created_at DESC);

CREATE TABLE IF NOT EXISTS ops_work_assignments (
 id TEXT PRIMARY KEY,
 module TEXT NOT NULL CHECK(module IN ('leads','orders')),
 record_id TEXT NOT NULL,
 origin TEXT NOT NULL CHECK(origin IN ('source','manual')),
 assigned_to TEXT NOT NULL,
 assigned_role TEXT NOT NULL CHECK(assigned_role IN ('sales','staff')),
 sequence INTEGER NOT NULL UNIQUE,
 created_at TEXT NOT NULL,
 UNIQUE(module,record_id)
);
CREATE INDEX IF NOT EXISTS ops_work_assignments_actor_idx
 ON ops_work_assignments(assigned_to,created_at DESC);

CREATE TABLE IF NOT EXISTS ops_work_routing_cursors (
 stream TEXT PRIMARY KEY CHECK(stream IN ('source_leads','source_orders','manual_leads','manual_orders')),
 after_jd REAL NOT NULL,
 after_id TEXT NOT NULL,
 revision INTEGER NOT NULL DEFAULT 1 CHECK(revision>=1),
 cycle_until TEXT
);
