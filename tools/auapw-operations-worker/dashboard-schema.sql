-- Internal, explicitly entered actual direct costs. Apply only to OPS.
-- This migration does not alter source orders, collect payments or move money.
CREATE TABLE IF NOT EXISTS ops_order_costs (
  order_id TEXT PRIMARY KEY,
  currency TEXT NOT NULL CHECK (currency = 'USD'),
  purchase_cents INTEGER NOT NULL CHECK (typeof(purchase_cents) = 'integer' AND purchase_cents BETWEEN 0 AND 9007199254740991),
  shipping_cents INTEGER NOT NULL CHECK (typeof(shipping_cents) = 'integer' AND shipping_cents BETWEEN 0 AND 9007199254740991),
  other_cents INTEGER NOT NULL CHECK (typeof(other_cents) = 'integer' AND other_cents BETWEEN 0 AND 9007199254740991),
  revision INTEGER NOT NULL CHECK (revision BETWEEN 1 AND 2147483647),
  last_request_id TEXT NOT NULL,
  updated_by TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '' CHECK (length(note) <= 2000),
  CHECK (purchase_cents + shipping_cents + other_cents <= 9007199254740991)
);

CREATE TABLE IF NOT EXISTS ops_order_cost_events (
  request_id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  payload_hash TEXT NOT NULL CHECK (length(payload_hash) = 64),
  expected_revision INTEGER NOT NULL CHECK (expected_revision >= 0),
  revision INTEGER NOT NULL CHECK (revision = expected_revision + 1),
  receipt_json TEXT NOT NULL CHECK (json_valid(receipt_json)),
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ops_order_cost_events_by_order ON ops_order_cost_events(order_id, revision);
CREATE INDEX IF NOT EXISTS ops_order_cost_events_by_actor ON ops_order_cost_events(actor_id, created_at DESC);
