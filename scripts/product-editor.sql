-- Run against the reviewed target after the manual-products and merchant migrations.
-- Existing legacy rows retain their existing replacement-upload visibility rules.
ALTER TABLE public.manual_products ADD COLUMN IF NOT EXISTS gallery jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE public.manual_products ADD COLUMN IF NOT EXISTS availability text;
ALTER TABLE public.manual_products ADD COLUMN IF NOT EXISTS quantity integer;
ALTER TABLE public.manual_products ADD COLUMN IF NOT EXISTS condition text;
ALTER TABLE public.manual_products ADD COLUMN IF NOT EXISTS publication_state text NOT NULL DEFAULT 'legacy';
ALTER TABLE public.manual_products ADD COLUMN IF NOT EXISTS published_at timestamptz;

CREATE TABLE IF NOT EXISTS public.product_publication_links (
  listing_id text PRIMARY KEY,
  brand text NOT NULL,
  slug text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (brand, slug)
);

CREATE TABLE IF NOT EXISTS public.product_editor_drafts (
  target_key text PRIMARY KEY,
  values_json jsonb NOT NULL,
  revision uuid NOT NULL,
  actor_id text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.product_editor_events (
  id uuid PRIMARY KEY,
  target_key text NOT NULL,
  actor_id text NOT NULL,
  actor_email text NOT NULL,
  actor_name text NOT NULL,
  actor_role text NOT NULL,
  intent text NOT NULL CHECK (intent IN ('save_draft', 'publish', 'unpublish')),
  payload_hash text NOT NULL,
  previous_version text NOT NULL,
  next_version text NOT NULL,
  changed_fields jsonb NOT NULL,
  response_json jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS product_editor_events_target_time_idx ON public.product_editor_events (target_key, created_at DESC);
CREATE INDEX IF NOT EXISTS product_editor_events_actor_time_idx ON public.product_editor_events (actor_id, created_at DESC);
