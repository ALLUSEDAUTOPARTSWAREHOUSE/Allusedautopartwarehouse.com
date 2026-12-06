CREATE TABLE IF NOT EXISTS public.knowledge_articles (
  id uuid PRIMARY KEY,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published','unpublished')),
  draft_values jsonb,
  published_values jsonb,
  revision uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  published_at timestamptz
);
CREATE INDEX IF NOT EXISTS knowledge_published_time_idx ON public.knowledge_articles (status, updated_at DESC, id);
CREATE INDEX IF NOT EXISTS knowledge_published_audience_idx ON public.knowledge_articles USING gin ((published_values->'audience')) WHERE status='published';
CREATE TABLE IF NOT EXISTS public.knowledge_events (
  id uuid PRIMARY KEY,
  article_id uuid NOT NULL,
  actor_id text NOT NULL,
  actor_email text NOT NULL,
  actor_name text NOT NULL,
  actor_role text NOT NULL,
  intent text NOT NULL CHECK (intent IN ('create_draft','save_draft','publish','unpublish')),
  payload_hash text NOT NULL,
  previous_version text,
  next_version text NOT NULL,
  response_json jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS knowledge_events_article_time_idx ON public.knowledge_events (article_id,created_at DESC);
