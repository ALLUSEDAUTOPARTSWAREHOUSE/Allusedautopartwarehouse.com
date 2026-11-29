-- Additive shipment storage. Existing order/payment states are not inferred or overwritten.
CREATE TABLE IF NOT EXISTS public.fulfillment_settings (
 id integer PRIMARY KEY CHECK(id=1), automatic_email boolean NOT NULL DEFAULT false,
 updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO public.fulfillment_settings(id,automatic_email) VALUES(1,false) ON CONFLICT(id) DO NOTHING;
CREATE TABLE IF NOT EXISTS public.fulfillment_settings_events (
 id uuid PRIMARY KEY, actor_id text NOT NULL, actor_name text NOT NULL, actor_role text NOT NULL,
 automatic_email boolean NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.shipment_events (
 id uuid PRIMARY KEY, sequence bigserial NOT NULL UNIQUE, order_id text NOT NULL REFERENCES public.orders(id),
 actor_id text NOT NULL, actor_name text NOT NULL, actor_role text NOT NULL,
 payload_hash text NOT NULL, carrier text NOT NULL, tracking_number text NOT NULL,
 shipment_status text NOT NULL CHECK(shipment_status IN ('tracking_recorded','dispatched','in_transit','delivered','exception')),
 customer_note text NOT NULL DEFAULT '', evidence text NOT NULL DEFAULT 'manual_staff_entry' CHECK(evidence='manual_staff_entry'),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS shipment_events_by_order ON public.shipment_events(order_id,sequence DESC);
CREATE TABLE IF NOT EXISTS public.order_shipments (
 order_id text PRIMARY KEY REFERENCES public.orders(id), event_id uuid NOT NULL REFERENCES public.shipment_events(id),
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.shipment_email_outbox (
 id uuid PRIMARY KEY, event_id uuid NOT NULL UNIQUE REFERENCES public.shipment_events(id), order_id text NOT NULL REFERENCES public.orders(id),
 snapshot jsonb NOT NULL, status text NOT NULL CHECK(status IN ('held','queued','sending','retry_pending','accepted','failed','needs_review','cancelled')),
 attempts integer NOT NULL DEFAULT 0 CHECK(attempts>=0 AND attempts<=3),
 available_at timestamptz NOT NULL DEFAULT now(), first_attempt_at timestamptz,
 lease_until timestamptz, claim_id uuid, provider_id text, last_code text,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS shipment_email_due ON public.shipment_email_outbox(status,available_at,created_at,id);
CREATE INDEX IF NOT EXISTS shipment_email_order ON public.shipment_email_outbox(order_id,created_at DESC);
