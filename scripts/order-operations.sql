-- Internal operational records only. This migration imports no workbook or payment data.
CREATE TABLE IF NOT EXISTS public.order_ops_orders (
  order_id text PRIMARY KEY REFERENCES public.orders(id), version integer NOT NULL DEFAULT 1 CHECK(version > 0),
  sales_owner_id text, invoice_author_id text, handler_id text, buyer_id text, finance_owner_id text,
  warranty_terms text NOT NULL DEFAULT '', promised_mileage integer CHECK(promised_mileage >= 0 AND promised_mileage <= 3000000),
  promise_notes text NOT NULL DEFAULT '', sale_date date,
  invoice_status text NOT NULL DEFAULT 'not_recorded' CHECK(invoice_status IN ('not_recorded','draft','issued','paid','void')),
  selling_price_cents bigint CHECK(selling_price_cents >= 0 AND selling_price_cents <= 9999999999),
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS order_ops_orders_sales ON public.order_ops_orders(sales_owner_id,order_id);
CREATE INDEX IF NOT EXISTS order_ops_orders_handler ON public.order_ops_orders(handler_id,order_id);
CREATE INDEX IF NOT EXISTS order_ops_orders_buyer ON public.order_ops_orders(buyer_id,order_id);
CREATE INDEX IF NOT EXISTS order_ops_orders_finance ON public.order_ops_orders(finance_owner_id,order_id);

CREATE TABLE IF NOT EXISTS public.order_ops_suppliers (
  id uuid PRIMARY KEY, name text NOT NULL, email text NOT NULL DEFAULT '', phone text NOT NULL DEFAULT '',
  address text NOT NULL DEFAULT '', notes text NOT NULL DEFAULT '', owner_staff_id text,
  status text NOT NULL DEFAULT 'active' CHECK(status IN ('active','dnc')), restriction_reason text NOT NULL DEFAULT '',
  version integer NOT NULL DEFAULT 1 CHECK(version > 0),
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK(status <> 'dnc' OR length(trim(restriction_reason)) > 0)
);
CREATE INDEX IF NOT EXISTS order_ops_suppliers_owner ON public.order_ops_suppliers(owner_staff_id,status,id);

CREATE TABLE IF NOT EXISTS public.order_ops_purchase_orders (
  id uuid PRIMARY KEY, order_id text NOT NULL REFERENCES public.orders(id),
  supplier_id uuid NOT NULL REFERENCES public.order_ops_suppliers(id), buyer_id text,
  status text NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','sent','confirmed','received','cancelled')),
  reference text NOT NULL DEFAULT '', description text NOT NULL DEFAULT '', notes text NOT NULL DEFAULT '',
  expected_cents bigint NOT NULL DEFAULT 0 CHECK(expected_cents >= 0 AND expected_cents <= 9999999999), expected_on date,
  version integer NOT NULL DEFAULT 1 CHECK(version > 0),
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS order_ops_po_order ON public.order_ops_purchase_orders(order_id,updated_at DESC,id);
CREATE INDEX IF NOT EXISTS order_ops_po_buyer ON public.order_ops_purchase_orders(buyer_id,status,created_at,id);
CREATE INDEX IF NOT EXISTS order_ops_po_supplier ON public.order_ops_purchase_orders(supplier_id,id);

CREATE TABLE IF NOT EXISTS public.order_ops_cases (
  id uuid PRIMARY KEY, order_id text NOT NULL REFERENCES public.orders(id),
  supplier_id uuid REFERENCES public.order_ops_suppliers(id), po_id uuid REFERENCES public.order_ops_purchase_orders(id),
  assigned_staff_id text, kind text NOT NULL CHECK(kind IN ('customer_refund','supplier_recovery','dispute','support','store_credit')),
  title text NOT NULL, status text NOT NULL DEFAULT 'open' CHECK(status IN ('open','in_progress','awaiting_customer','awaiting_supplier','approved','partially_settled','settled','resolved','cancelled')),
  reason text NOT NULL DEFAULT '', notes text NOT NULL DEFAULT '', expected_cents bigint NOT NULL DEFAULT 0 CHECK(expected_cents >= 0 AND expected_cents <= 9999999999),
  promised_on date, due_on date, version integer NOT NULL DEFAULT 1 CHECK(version > 0),
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS order_ops_cases_order ON public.order_ops_cases(order_id,updated_at DESC,id);
CREATE INDEX IF NOT EXISTS order_ops_cases_owner ON public.order_ops_cases(assigned_staff_id,status,created_at,id);
CREATE INDEX IF NOT EXISTS order_ops_cases_due ON public.order_ops_cases(status,due_on,id);

-- Posted evidence is immutable. Corrections append a matching reversal row.
CREATE TABLE IF NOT EXISTS public.order_ops_entries (
  id uuid PRIMARY KEY, order_id text NOT NULL REFERENCES public.orders(id),
  po_id uuid REFERENCES public.order_ops_purchase_orders(id), case_id uuid REFERENCES public.order_ops_cases(id),
  category text NOT NULL CHECK(category IN ('cost_price','own_shipping','additional_shipping','customer_refund_dispute','return_shipment','replacement_buy','replacement_shipment','yard_refund','write_off','store_credit_redemption','case_write_off')),
  amount_cents bigint NOT NULL CHECK(amount_cents > 0 AND amount_cents <= 9999999999),
  reverses_id uuid REFERENCES public.order_ops_entries(id), occurred_on date NOT NULL,
  reference text NOT NULL CHECK(length(trim(reference)) >= 3), note text NOT NULL DEFAULT '',
  actor_id text NOT NULL, actor_name text NOT NULL, actor_role text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(), CHECK(reverses_id IS NULL OR reverses_id <> id)
);
CREATE UNIQUE INDEX IF NOT EXISTS order_ops_entries_once ON public.order_ops_entries(order_id,reference);
CREATE UNIQUE INDEX IF NOT EXISTS order_ops_entries_one_reversal ON public.order_ops_entries(reverses_id) WHERE reverses_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS order_ops_entries_order ON public.order_ops_entries(order_id,created_at DESC,id);
CREATE INDEX IF NOT EXISTS order_ops_entries_po ON public.order_ops_entries(po_id,id);
CREATE INDEX IF NOT EXISTS order_ops_entries_case ON public.order_ops_entries(case_id,id);

CREATE TABLE IF NOT EXISTS public.order_ops_events (
  id uuid PRIMARY KEY, request_id uuid NOT NULL, order_id text, supplier_id uuid,
  entity_type text NOT NULL, entity_id text NOT NULL, actor_id text NOT NULL, actor_name text NOT NULL, actor_role text NOT NULL,
  action text NOT NULL, summary text NOT NULL, changed_fields jsonb NOT NULL DEFAULT '[]', detail_json jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS order_ops_events_order ON public.order_ops_events(order_id,created_at DESC,id);
CREATE INDEX IF NOT EXISTS order_ops_events_supplier ON public.order_ops_events(supplier_id,created_at DESC,id);
CREATE INDEX IF NOT EXISTS order_ops_events_entity ON public.order_ops_events(entity_type,entity_id,created_at DESC,id);
CREATE TABLE IF NOT EXISTS public.order_ops_requests (
  id uuid PRIMARY KEY, actor_id text NOT NULL, payload_hash text NOT NULL,
  order_id text, supplier_id uuid, receipt_json jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
