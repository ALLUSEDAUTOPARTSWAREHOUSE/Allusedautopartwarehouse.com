import "server-only"
import { pool } from "@/lib/db"
import { accountEmailSender } from "@/lib/email-sender"

/**
 * Self-check for the admin: which settings are configured (names only, never
 * values) and whether every table and column the admin reads exists, with the
 * database's own error when something is missing.
 */

export interface EnvCheck {
  name: string
  set: boolean
  required: boolean
  purpose: string
}

export interface TableCheck {
  table: string
  purpose: string
  ok: boolean
  rows: number | null
  error: string | null
}

const anySet = (...names: string[]) => names.some((n) => Boolean(process.env[n]?.trim()))

/** Match staff invitation origin acceptance without fetching the configured host. */
function invitationOriginConfigured() {
  try {
    const configured = process.env.AUAPW_PUBLIC_URL || process.env.BETTER_AUTH_URL
    if (!configured) return false
    const url = new URL(configured)
    return url.protocol === 'https:' && !url.username && !url.password
  } catch { return false }
}

export function checkEnvironment(): EnvCheck[] {
  return [
    { name: "DATABASE_URL", set: anySet("DATABASE_URL"), required: true, purpose: "Orders, quotes, chats and every admin page" },
    { name: "ADMIN_PASSWORD", set: anySet("ADMIN_PASSWORD"), required: false, purpose: "Owner bootstrap/fallback password when no saved administrator password exists. A saved database password takes precedence; presence does not verify sign-in." },
    { name: "BETTER_AUTH_SECRET", set: anySet("BETTER_AUTH_SECRET", "ADMIN_SESSION_SECRET"), required: true, purpose: "Signs admin and customer sessions" },
    { name: "RESEND_API_KEY", set: anySet("RESEND_API_KEY"), required: true, purpose: "Order, quote and daily-report emails" },
    { name: "ADMIN_RESET_SECRET", set: anySet("ADMIN_RESET_SECRET"), required: false, purpose: "Dedicated secret required for administrator password-reset codes. Session secrets do not substitute for it." },
    { name: "ADMIN_RESET_FROM, EMAIL_FROM or RESEND_EMAIL_DOMAIN", set: Boolean(accountEmailSender()), required: false, purpose: "Required for staff/customer invitations and administrator password reset. Checks a configured non-test sender; domain verification and delivery still require the email provider." },
    { name: "BLOB_READ_WRITE_TOKEN", set: anySet("BLOB_READ_WRITE_TOKEN"), required: false, purpose: "Required for private catalog upload, import and recovery. Presence does not verify the target store or its access permissions." },
    { name: "AUAPW_PUBLIC_URL or BETTER_AUTH_URL", set: invitationOriginConfigured(), required: false, purpose: "Required for staff invitation/setup links: explicitly configured HTTPS URL without embedded credentials. Syntax is checked; domain ownership and reachability are not verified." },
    { name: "RESEND_READ_API_KEY", set: anySet("RESEND_READ_API_KEY"), required: false, purpose: "Optional separate Resend credential for email/domain indexes in Communications" },
    { name: "RESEND_RECEIVING_ENABLED", set: process.env.RESEND_RECEIVING_ENABLED === 'true', required: false, purpose: "Enables received-email indexing after Resend receiving is configured for the intended domain" },
    { name: "JUSTCALL_API_KEY", set: anySet("JUSTCALL_API_KEY"), required: false, purpose: "JustCall phone call index (requires the matching API secret)" },
    { name: "JUSTCALL_API_SECRET", set: anySet("JUSTCALL_API_SECRET"), required: false, purpose: "Server-side JustCall authentication; never returned to the dashboard" },
    { name: "GOOGLE_ADS_CUSTOMER_ID", set: anySet("GOOGLE_ADS_CUSTOMER_ID"), required: false, purpose: "Google Ads account for marketing spend and reviewed budget changes" },
    { name: "GOOGLE_ADS_DEVELOPER_TOKEN", set: anySet("GOOGLE_ADS_DEVELOPER_TOKEN"), required: false, purpose: "Google Ads API developer authorization" },
    { name: "GOOGLE_ADS_ACCESS_TOKEN or OAuth refresh configuration", set: anySet("GOOGLE_ADS_ACCESS_TOKEN") || ["GOOGLE_ADS_CLIENT_ID", "GOOGLE_ADS_CLIENT_SECRET", "GOOGLE_ADS_REFRESH_TOKEN"].every(name => anySet(name)), required: false, purpose: "Server-side Google Ads account authorization; presence does not verify access" },
    { name: "META_AD_ACCOUNT_ID", set: anySet("META_AD_ACCOUNT_ID"), required: false, purpose: "Meta Ads account for marketing spend and reviewed ad-set daily budgets" },
    { name: "META_ADS_ACCESS_TOKEN", set: anySet("META_ADS_ACCESS_TOKEN"), required: false, purpose: "Server-side Meta account authorization; never returned to the dashboard" },
    {
      name: "EMAIL_FROM or RESEND_EMAIL_DOMAIN",
      set: anySet("EMAIL_FROM", "RESEND_EMAIL_DOMAIN"),
      required: false,
      purpose: "Emails to customers (needs a domain verified in Resend)",
    },
    { name: "STRIPE_SECRET_KEY", set: anySet("STRIPE_SECRET_KEY"), required: false, purpose: "Card payments at checkout" },
    {
      name: "NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY",
      set: anySet("NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY"),
      required: false,
      purpose: "Shows the card form at checkout",
    },
    { name: "STRIPE_WEBHOOK_SECRET", set: anySet("STRIPE_WEBHOOK_SECRET"), required: false, purpose: "Confirms card payments within seconds" },
    { name: "CRON_SECRET", set: anySet("CRON_SECRET"), required: false, purpose: "Required when scheduled jobs or automation are enabled. All protected cron routes reject requests while this setting is absent." },
    { name: "AUAPW_CRM_SYNC_ENABLED", set: process.env.AUAPW_CRM_SYNC_ENABLED === 'true', required: false, purpose: "Opt-in daily native CRM matching (up to 100 pending/stale records). Requires CRON_SECRET and reviewed CRM sync storage; default off. Presence does not prove that a run succeeded." },
    { name: "AUAPW_SUPPORT_PHONE", set: Boolean(process.env.AUAPW_SUPPORT_PHONE && /^[+\d() .-]{7,40}$/.test(process.env.AUAPW_SUPPORT_PHONE.trim())), required: false, purpose: "Optional verified secondary company line for unsent Content studio response templates. Syntax only; ownership is not checked." },
    { name: "AUAPW_COMPANY_ADDRESS", set: anySet("AUAPW_COMPANY_ADDRESS"), required: false, purpose: "Optional verified company mailing address for unsent Content studio response templates." },
    {
      name: "AI_GATEWAY_API_KEY or VERCEL_OIDC_TOKEN",
      set: anySet("AI_GATEWAY_API_KEY", "VERCEL_OIDC_TOKEN"),
      required: false,
      purpose: "AI Gateway authentication using an API key or Vercel OIDC token. This presence check does not verify provider/model access, token validity, credits or quota.",
    },
    {
      name: "AUAPW_ADMIN_AI_MODEL",
      set: anySet("AUAPW_ADMIN_AI_MODEL"),
      required: false,
      purpose: "Optional AI Gateway model override; defaults to openai/gpt-4o-mini",
    },
  ]
}

// Each check selects exactly the columns the code reads, so a missing column
// shows up here by name instead of as an empty dashboard.
const TABLES: { table: string; columns: string; purpose: string }[] = [
  {
    table: "orders",
    columns:
      "id, ordernumber, status, totalamount, subtotal, tax, shippingcost, shippingaddress, items, checkout_details, customer_name, customer_email, customer_phone, customer_notes, internal_notes, payment_gateway, stripe_session_id, createdat, updatedat",
    purpose: "Orders, revenue numbers, customers",
  },
  {
    table: "leads",
    columns:
      "id, full_name, phone, email, part_type, make, model, year, part_option, state, zip, notes, source, page_url, product_name, product_url, user_id, status, quote_amount, internal_notes, created_at, updated_at",
    purpose: "Quote requests, win rate, customers",
  },
  { table: "chat_conversations", columns: "id, guest_id, status, unread_for_admin, last_message_at", purpose: "Live chat inbox" },
  { table: "chat_messages", columns: "id, conversation_id, sender, body, created_at", purpose: "Live chat messages" },
  { table: "product_overrides", columns: "brand, slug, price, hidden, exclude_from_feed, updated_at", purpose: "Price and page fixes" },
  { table: "manual_products", columns: "id, brand, slug, name, price, source, gallery, availability, quantity, condition, publication_state, published_at, created_at", purpose: "Products added and published in the admin" },
  { table: "product_publication_links", columns: "listing_id, brand, slug, created_at", purpose: "Exact inventory-to-storefront product links" },
  { table: "product_editor_drafts", columns: "target_key, values_json, revision, actor_id, updated_at", purpose: "Private product drafts" },
  { table: "product_editor_events", columns: "id, target_key, actor_id, intent, previous_version, next_version, created_at", purpose: "Product publishing audit" },
  { table: "knowledge_articles", columns: "id, status, draft_values, published_values, revision, updated_at, published_at", purpose: "Approved parts guidance and private article drafts" },
  { table: "knowledge_events", columns: "id, article_id, actor_id, intent, previous_version, next_version, created_at", purpose: "Knowledge publishing audit" },
  { table: "merchant_feed_fetches", columns: "id, fetched_at, user_agent, brand, is_google", purpose: "Google feed fetch log" },
  { table: "merchant_feed_snapshots", columns: "day, taken_at, total, eligible, brands, alerts", purpose: "Daily feed health history" },
  { table: "payment_gateways", columns: `id, name, slug, type, "isEnabled", "isDefault", "sortOrder"`, purpose: "Payment methods at checkout" },
  { table: "staff_members", columns: `id, name, email, role, access_level, status`, purpose: "Team directory and live Limited/All access" },
  { table: "staff_credentials", columns: "staff_id, password_hash, session_version, updated_at", purpose: "Individual credential/session schema; metadata check only, no password hashes are read" },
  { table: "admin_security_settings", columns: "id, password_hash, session_version, updated_at", purpose: "Owner password and session-revocation schema; metadata check only, no password hashes are read" },
  { table: "admin_commands", columns: "id, kind, status, actor_email, summary, payload, preview, target_id, target_fingerprint, result, created_at, expires_at, decided_at, decided_by", purpose: "Saved AI user-management approvals and command receipts" },
  { table: "admin_command_events", columns: "id, command_id, actor_email, action, outcome, detail, created_at", purpose: "AI command approval and execution audit" },
  { table: "record_activity", columns: "id, actor_id, actor_name, actor_role, record_type, record_id, action, outcome, source_status, note, created_at", purpose: "Assigned record opens, outcomes and saved-status audit" },
  { table: "staff_provisioning_requests", columns: "id, actor_id, staff_id, profile_updated_at, name_provisional, invitation_request_id, created_at", purpose: "Duplicate-safe AI staff onboarding and its invitation link to a recorded request" },
  { table: "staff_access_events", columns: "id, actor_id, staff_id, action, created_at", purpose: "User-access audit" },
  { table: "staff_invites", columns: "id, staff_id, expires_at, consumed_at, accepted_at, request_id, requested_by, request_hash, delivery_state, delivery_recorded_at, provider_id, created_at", purpose: "Single-use staff invitations, exact retry receipts, provider outcomes and completed password setup" },
  { table: "followup_assignments", columns: "record_type, record_id, staff_id, assigned_by_email, created_at, updated_at", purpose: "Sales/support assignment ownership" },
  { table: "crm_contacts", columns: "id, contact_key, name, email, phone, updated_at", purpose: "Manual CRM contacts" },
  { table: "crm_contact_assignments", columns: "contact_key, staff_id, updated_at", purpose: "CRM contact ownership" },
  { table: "crm_tasks", columns: "id, contact_key, title, status, owner_staff_id, due_at, updated_at", purpose: "CRM follow-up tasks" },
  { table: "crm_notes", columns: "id, contact_key, body, author_id, created_at", purpose: "CRM contact notes" },
  { table: "crm_events", columns: "id, actor_id, action, contact_key, created_at", purpose: "CRM mutation audit" },
  { table: "crm_record_classifications", columns: "record_type, record_id, is_test, reason, version, updated_by, updated_at", purpose: "Explicit operational/test classification for CRM and analytics" },
  { table: "crm_sync_records", columns: "record_type, record_id, source_fingerprint, match_fingerprint, contact_key, related_order_id, match_status, match_method, reason_codes, reviewed, version, updated_by, updated_at", purpose: "Native source matching and stale-evidence detection" },
  { table: "crm_sync_runs", columns: "id, request_id, actor_id, actor_name, processed, linked, ambiguous, standalone, remaining, created_at", purpose: "Durable manual and scheduled matching runs" },
  { table: "crm_sync_requests", columns: "id, actor_id, payload_hash, receipt_json, created_at", purpose: "Exact retry receipts for CRM matching and classification" },
  { table: "crm_sync_events", columns: "id, request_id, actor_id, actor_name, action, record_type, record_id, detail, created_at", purpose: "Matching and test classification review history" },
  { table: "content_studio_runs", columns: "id, actor_id, actor_name, input_hash, input_json, evidence_json, draft_json, engine, model, format, status, revision, reviewed_by, review_reason, handoff_request_id, handoff_expected_version, created_at, updated_at", purpose: "Sourced content generation, approvals and recoverable product-draft handoff" },
  { table: "content_studio_events", columns: "id, run_id, actor_id, actor_name, action, payload_hash, detail, created_at", purpose: "Content generation and publication audit" },
  { table: "content_studio_pages", columns: "slug, run_id, document_json, visible, published_at, updated_at", purpose: "Explicitly published public parts guides" },
  { table: "order_ops_orders", columns: "order_id, version, sales_owner_id, invoice_author_id, handler_id, buyer_id, finance_owner_id, warranty_terms, promised_mileage, invoice_status, selling_price_cents", purpose: "Spreadsheet order responsibilities and agreed promises" },
  { table: "order_ops_suppliers", columns: "id, name, status, restriction_reason, owner_staff_id, version", purpose: "Supplier directory and DNC restrictions" },
  { table: "order_ops_purchase_orders", columns: "id, order_id, supplier_id, buyer_id, status, expected_cents, version", purpose: "Buying and purchase order reconciliation" },
  { table: "order_ops_cases", columns: "id, order_id, assigned_staff_id, kind, status, expected_cents, promised_on, due_on, version", purpose: "Customer refunds, supplier recoveries, disputes, support and store credit" },
  { table: "order_ops_entries", columns: "id, order_id, po_id, case_id, category, amount_cents, reverses_id, occurred_on, reference", purpose: "Immutable cost, refund and profit evidence" },
  { table: "order_ops_events", columns: "id, request_id, order_id, entity_type, entity_id, actor_id, action, changed_fields, created_at", purpose: "Operational edits and automatic assignment audit" },
  { table: "order_ops_requests", columns: "id, actor_id, payload_hash, receipt_json, created_at", purpose: "Duplicate-safe order operation receipts" },
  { table: "marketing_ledger", columns: "id, kind, amount_micros, currency, occurred_on, actor_id", purpose: "Recorded investment and expenses" },
  { table: "marketing_spend_daily", columns: "platform, account_id, day, currency, amount_micros, time_zone, synced_at", purpose: "Provider-confirmed daily ad spend" },
  { table: "marketing_spend_sync_windows", columns: "platform, account_id, from_day, to_day, checked_at", purpose: "Spend report freshness and empty-window protection" },
  { table: "marketing_sync_settings", columns: "platform, auto_sync, last_sync_at, last_sync_status", purpose: "Automatic marketing sync settings" },
  { table: "marketing_budget_proposals", columns: "id, actor_id, target_id, requested_micros, status, expires_at", purpose: "Reviewed provider budget changes" },
  { table: "marketing_audit_events", columns: "id, actor_id, action, target_id, created_at", purpose: "Marketing audit" },
  { table: "fulfillment_settings", columns: "id, automatic_email, updated_at", purpose: "Shipment Auto mode settings" },
  { table: "fulfillment_settings_events", columns: "id, actor_id, automatic_email, created_at", purpose: "Shipment Auto mode audit" },
  { table: "shipment_events", columns: "id, order_id, carrier, tracking_number, shipment_status, created_at", purpose: "Saved customer shipment history" },
  { table: "order_shipments", columns: "order_id, event_id, updated_at", purpose: "Current shipment state" },
  { table: "shipment_email_outbox", columns: "id, event_id, order_id, status, attempts, last_code, updated_at", purpose: "Durable customer notification queue" },
  { table: "staff_work_presence", columns: "staff_id, availability, updated_at", purpose: "Individual work availability" },
  { table: "staff_presence_tabs", columns: "staff_id, tab_id, sequence, visible, last_seen_at, last_interaction_at, session_version, session_expires_at", purpose: "Session-bound visible-tab heartbeats" },
  { table: "work_routing_settings", columns: "id, enabled, updated_at", purpose: "Automatic assignment setting" },
  { table: "chat_assignments", columns: "conversation_id, staff_id, updated_at", purpose: "Assigned support chats" },
  { table: "work_routing_events", columns: "id, actor_id, action, record_type, record_id, staff_id, outcome, created_at", purpose: "Automatic assignment and support-work audit" },
  { table: "staff_chat_reply_receipts", columns: "request_id, staff_id, conversation_id, body_hash, message_id", purpose: "Duplicate-safe support replies" },
]

export async function checkDatabase(): Promise<TableCheck[]> {
  return Promise.all(
    TABLES.map(async ({ table, columns, purpose }) => {
      try {
        await pool.query(`SELECT ${columns} FROM public.${table} LIMIT 0`)
        const { rows } = await pool.query(`SELECT count(*)::int AS n FROM public.${table}`)
        return { table, purpose, ok: true, rows: Number(rows[0]?.n ?? 0), error: null }
      } catch (error) {
        return { table, purpose, ok: false, rows: null, error: error instanceof Error ? error.message : String(error) }
      }
    }),
  )
}

/**
 * The repo's migration scripts, minus their seed data: every statement only
 * adds a missing table, column or index, so running it again changes nothing.
 * Orders and leads are created by the site's original setup and are only
 * extended here, never created, so a wrong guess can't shadow real data.
 */
const REPAIR_SQL = `
  ALTER TABLE IF EXISTS public.leads
    ADD COLUMN IF NOT EXISTS zip text,
    ADD COLUMN IF NOT EXISTS state text,
    ADD COLUMN IF NOT EXISTS part_option text,
    ADD COLUMN IF NOT EXISTS product_name text,
    ADD COLUMN IF NOT EXISTS product_url text,
    ADD COLUMN IF NOT EXISTS user_id text;

  ALTER TABLE IF EXISTS public.orders
    ADD COLUMN IF NOT EXISTS customer_name text,
    ADD COLUMN IF NOT EXISTS customer_email text,
    ADD COLUMN IF NOT EXISTS customer_phone text,
    ADD COLUMN IF NOT EXISTS customer_notes text,
    ADD COLUMN IF NOT EXISTS internal_notes text,
    ADD COLUMN IF NOT EXISTS payment_gateway text,
    ADD COLUMN IF NOT EXISTS stripe_session_id text,
    ADD COLUMN IF NOT EXISTS email_verified_at timestamptz,
    ADD COLUMN IF NOT EXISTS email_verify_token text,
    ADD COLUMN IF NOT EXISTS invoice_token text;

  CREATE TABLE IF NOT EXISTS public.chat_conversations (
    id text PRIMARY KEY,
    guest_id text NOT NULL,
    customer_name text,
    customer_email text,
    page_url text,
    status text NOT NULL DEFAULT 'open',
    unread_for_admin boolean NOT NULL DEFAULT true,
    unread_for_customer boolean NOT NULL DEFAULT false,
    last_message_at timestamptz NOT NULL DEFAULT now(),
    created_at timestamptz NOT NULL DEFAULT now()
  );
  CREATE TABLE IF NOT EXISTS public.chat_messages (
    id text PRIMARY KEY,
    conversation_id text NOT NULL,
    sender text NOT NULL CHECK (sender IN ('customer', 'admin')),
    body text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
  );

  CREATE TABLE IF NOT EXISTS public.product_overrides (
    brand text NOT NULL,
    slug text NOT NULL,
    title text,
    description text,
    price numeric(10, 2),
    image_url text,
    availability text,
    hidden boolean NOT NULL DEFAULT false,
    exclude_from_feed boolean NOT NULL DEFAULT false,
    notes text,
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (brand, slug)
  );
  CREATE TABLE IF NOT EXISTS public.merchant_feed_fetches (
    id serial PRIMARY KEY,
    fetched_at timestamptz NOT NULL DEFAULT now(),
    user_agent text,
    brand text,
    is_google boolean NOT NULL DEFAULT false
  );
  CREATE TABLE IF NOT EXISTS public.merchant_feed_snapshots (
    day date PRIMARY KEY,
    taken_at timestamptz NOT NULL DEFAULT now(),
    total integer NOT NULL,
    eligible integer NOT NULL,
    brands jsonb NOT NULL,
    alerts jsonb NOT NULL
  );
  CREATE TABLE IF NOT EXISTS public.manual_products (
    id serial PRIMARY KEY,
    brand text NOT NULL,
    slug text NOT NULL,
    name text NOT NULL,
    description text,
    price numeric(10, 2),
    image_url text,
    category text,
    model text,
    year text,
    source text NOT NULL DEFAULT 'manual',
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (brand, slug)
  );
  CREATE TABLE IF NOT EXISTS public.staff_members (
    "id" text PRIMARY KEY,
    "name" text NOT NULL,
    "email" text NOT NULL,
    "phone" text,
    "role" text NOT NULL,
    "department" text,
    "title" text,
    "status" text NOT NULL DEFAULT 'active',
    "notes" text,
    "createdAt" timestamptz NOT NULL DEFAULT now(),
    "updatedAt" timestamptz NOT NULL DEFAULT now()
  );
  CREATE TABLE IF NOT EXISTS public.followup_assignments (
    record_type text NOT NULL CHECK (record_type IN ('order', 'quote')),
    record_id text NOT NULL,
    staff_id text NOT NULL,
    assigned_by_email text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (record_type, record_id)
  );

  CREATE TABLE IF NOT EXISTS public.payment_gateways (
    "id" text PRIMARY KEY,
    "name" text NOT NULL,
    "slug" text NOT NULL UNIQUE,
    "type" text NOT NULL DEFAULT 'card',
    "description" text,
    "logo" text,
    "isEnabled" boolean NOT NULL DEFAULT false,
    "isDefault" boolean NOT NULL DEFAULT false,
    "sortOrder" integer NOT NULL DEFAULT 0,
    "config" jsonb,
    "instructions" text,
    "paymentLink" text,
    "envVarsRequired" json DEFAULT '[]'::json,
    "createdAt" timestamptz NOT NULL DEFAULT now(),
    "updatedAt" timestamptz NOT NULL DEFAULT now()
  );
  ALTER TABLE public.payment_gateways
    ADD COLUMN IF NOT EXISTS "instructions" text,
    ADD COLUMN IF NOT EXISTS "paymentLink" text,
    ADD COLUMN IF NOT EXISTS "envVarsRequired" json DEFAULT '[]'::json;
`

export async function repairDatabase(): Promise<void> {
  const client = await pool.connect()
  try {
    await client.query("BEGIN")
    await client.query(REPAIR_SQL)
    await client.query("COMMIT")
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {})
    throw error
  } finally {
    client.release()
  }
}
