CREATE TABLE IF NOT EXISTS public.content_studio_runs (
  id uuid PRIMARY KEY, actor_id text NOT NULL, actor_name text NOT NULL,
  input_hash text NOT NULL, input_json jsonb NOT NULL, evidence_json jsonb NOT NULL,
  draft_json jsonb, engine text NOT NULL CHECK(engine IN ('template','ai')), model text,
  format text NOT NULL CHECK(format IN ('listing','buyer_guide','faq','landing_page')),
  status text NOT NULL CHECK(status IN ('generating','pending_review','approved','rejected','saved_draft','published','failed','handoff_pending')),
  revision uuid NOT NULL, reviewed_by text, review_reason text, error_message text,
  handoff_request_id uuid, handoff_expected_version text,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS content_studio_runs_queue_idx ON public.content_studio_runs(status,updated_at DESC,id);
CREATE TABLE IF NOT EXISTS public.content_studio_events (
  id uuid PRIMARY KEY, run_id uuid NOT NULL REFERENCES public.content_studio_runs(id),
  actor_id text NOT NULL, actor_name text NOT NULL, action text NOT NULL,
  payload_hash text NOT NULL, detail jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS content_studio_events_run_idx ON public.content_studio_events(run_id,created_at DESC);
CREATE TABLE IF NOT EXISTS public.content_studio_pages (
  slug text PRIMARY KEY, run_id uuid NOT NULL UNIQUE REFERENCES public.content_studio_runs(id),
  document_json jsonb NOT NULL, visible boolean NOT NULL DEFAULT false,
  published_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
