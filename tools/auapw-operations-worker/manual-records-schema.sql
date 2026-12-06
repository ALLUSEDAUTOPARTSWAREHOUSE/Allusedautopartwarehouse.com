-- Staff-entered records live only in OPS. This additive schema never writes to
-- the staging source database, reserves inventory, or executes a payment.
CREATE TABLE IF NOT EXISTS ops_manual_records (
 id TEXT PRIMARY KEY,
 module TEXT NOT NULL CHECK (module IN ('leads','orders')),
 request_id TEXT NOT NULL UNIQUE,
 actor_id TEXT NOT NULL,
 actor_name TEXT NOT NULL,
 actor_role TEXT NOT NULL CHECK (actor_role IN ('sales','staff','manager','admin')),
 payload_hash TEXT NOT NULL CHECK (length(payload_hash)=64),
 record_json TEXT NOT NULL CHECK (json_valid(record_json)),
 items_json TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(items_json) AND json_type(items_json)='array'),
 receipt_json TEXT NOT NULL CHECK (json_valid(receipt_json)),
 created_at TEXT NOT NULL,
 updated_at TEXT NOT NULL,
 CHECK (json_extract(record_json,'$.id')=id),
 CHECK (json_extract(record_json,'$.origin')='manual'),
 CHECK (json_extract(record_json,'$.status')='new'),
 CHECK (module <> 'orders' OR json_extract(record_json,'$.payment_status')='unpaid')
);
CREATE INDEX IF NOT EXISTS ops_manual_records_by_module_time ON ops_manual_records(module,created_at DESC,id);
CREATE INDEX IF NOT EXISTS ops_manual_records_by_actor ON ops_manual_records(actor_id,module,created_at DESC);
CREATE INDEX IF NOT EXISTS ops_manual_records_by_update ON ops_manual_records(module,updated_at DESC,id);
