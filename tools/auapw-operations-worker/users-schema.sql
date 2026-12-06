-- Create-only team-account receipts belong to the existing staging identity
-- database, bound explicitly as IDENTITY. This migration does not modify users,
-- passwords, roles, business records, settings, or existing authentication.
CREATE TABLE IF NOT EXISTS portal_user_creation_requests (
 request_id TEXT PRIMARY KEY,
 actor_id TEXT NOT NULL,
 actor_name TEXT NOT NULL,
 payload_hash TEXT NOT NULL CHECK (length(payload_hash)=64),
 user_id TEXT NOT NULL UNIQUE REFERENCES users(id),
 name TEXT NOT NULL,
 email TEXT NOT NULL,
 role TEXT NOT NULL CHECK (role IN ('sales','staff','manager','admin')),
 receipt_json TEXT NOT NULL CHECK (json_valid(receipt_json)),
 created_at TEXT NOT NULL,
 CHECK (json_extract(receipt_json,'$.requestId')=request_id),
 CHECK (json_extract(receipt_json,'$.user.id')=user_id),
 CHECK (json_extract(receipt_json,'$.user.email')=email),
 CHECK (json_extract(receipt_json,'$.user.role')=role)
);
CREATE INDEX IF NOT EXISTS portal_user_creation_by_actor
 ON portal_user_creation_requests(actor_id,created_at DESC);
