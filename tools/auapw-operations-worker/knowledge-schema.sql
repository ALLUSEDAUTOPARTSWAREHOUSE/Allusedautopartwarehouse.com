-- Additive knowledge storage in the operations database only. This migration
-- never touches the commerce/source database and never publishes starter data.
CREATE TABLE IF NOT EXISTS ops_knowledge_articles (
  id TEXT PRIMARY KEY,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published','unpublished')),
  draft_json TEXT CHECK (draft_json IS NULL OR json_valid(draft_json)),
  published_json TEXT CHECK (published_json IS NULL OR json_valid(published_json)),
  revision TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  published_at TEXT,
  CHECK (draft_json IS NOT NULL OR published_json IS NOT NULL),
  CHECK (status <> 'published' OR (published_json IS NOT NULL AND published_at IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS ops_knowledge_published_time ON ops_knowledge_articles(status,published_at DESC,id);
CREATE INDEX IF NOT EXISTS ops_knowledge_updated_time ON ops_knowledge_articles(updated_at DESC,id);
CREATE TABLE IF NOT EXISTS ops_knowledge_events (
  id TEXT PRIMARY KEY,
  article_id TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  actor_email TEXT NOT NULL DEFAULT '',
  actor_name TEXT NOT NULL,
  actor_role TEXT NOT NULL,
  intent TEXT NOT NULL CHECK (intent IN ('create_draft','save_draft','publish','unpublish')),
  payload_hash TEXT NOT NULL CHECK (length(payload_hash)=64),
  previous_version TEXT,
  next_version TEXT NOT NULL CHECK (length(next_version)=64),
  response_json TEXT NOT NULL CHECK (json_valid(response_json)),
  created_at TEXT NOT NULL,
  FOREIGN KEY (article_id) REFERENCES ops_knowledge_articles(id)
);
CREATE INDEX IF NOT EXISTS ops_knowledge_history_time ON ops_knowledge_events(created_at DESC,id DESC);
CREATE INDEX IF NOT EXISTS ops_knowledge_article_history ON ops_knowledge_events(article_id,created_at DESC,id DESC);
