-- Private staff conversations live only in OPS. No identity or commerce writes.
CREATE TABLE IF NOT EXISTS portal_chat_threads (
 id TEXT PRIMARY KEY,
 owner_id TEXT NOT NULL,
 owner_role TEXT NOT NULL CHECK(owner_role IN ('sales','staff','manager','admin')),
 authentication_mode TEXT NOT NULL CHECK(authentication_mode IN ('individual','shared')),
 title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 120),
 provider TEXT NOT NULL DEFAULT 'built_in' CHECK(provider IN ('built_in','openai','anthropic')),
 context_module TEXT CHECK(context_module IS NULL OR context_module IN ('leads','orders')),
 context_record_id TEXT,
 created_at TEXT NOT NULL,
 updated_at TEXT NOT NULL,
 CHECK((context_module IS NULL AND context_record_id IS NULL) OR (context_module IS NOT NULL AND context_record_id IS NOT NULL AND length(context_record_id) BETWEEN 1 AND 200))
);
CREATE INDEX IF NOT EXISTS portal_chat_threads_owner_idx
 ON portal_chat_threads(owner_id,owner_role,authentication_mode,updated_at DESC);

CREATE TABLE IF NOT EXISTS portal_chat_turns (
 request_id TEXT PRIMARY KEY,
 thread_id TEXT NOT NULL REFERENCES portal_chat_threads(id) ON DELETE CASCADE,
 payload_hash TEXT NOT NULL CHECK(length(payload_hash)=64),
 claim_token TEXT NOT NULL,
 message TEXT NOT NULL CHECK(length(message) BETWEEN 1 AND 4000),
 mode TEXT NOT NULL CHECK(mode IN ('chat','email','rewrite','follow_up')),
 tone TEXT NOT NULL CHECK(tone IN ('professional','friendly','concise')),
 status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','completed','failed')),
 result_json TEXT CHECK(result_json IS NULL OR json_valid(result_json)),
 sources_json TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(sources_json)),
 context_version TEXT CHECK(context_version IS NULL OR length(context_version)=64),
 error_code TEXT,
 created_at TEXT NOT NULL,
 expires_at TEXT NOT NULL,
 finished_at TEXT,
 CHECK(status='completed' OR result_json IS NULL)
);
CREATE INDEX IF NOT EXISTS portal_chat_turns_thread_idx
 ON portal_chat_turns(thread_id,created_at,request_id);
-- The unique index is an independent final guard against concurrent model turns.
CREATE UNIQUE INDEX IF NOT EXISTS portal_chat_turns_pending_idx
 ON portal_chat_turns(thread_id) WHERE status='pending';
