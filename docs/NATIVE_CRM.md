# Native CRM workspace

The CRM uses the existing administration session and PostgreSQL database. It reads the original `public.leads` and `public.orders` records in place. It does not copy orders or leads into a second system or connect to an external CRM account.

The contact index groups exact normalized emails and phone digits, with source IDs for records carrying neither. The matching service can connect a phone-only source to one unique email identity using current evidence. Shared/conflicting phones require review; changed source evidence immediately stops applying a stale link. Current unique aliases can preserve earlier CRM notes, tasks and a unique owner without rewriting their stored keys. The detail API returns both requested and canonical keys. See [CRM_SYNC.md](./CRM_SYNC.md) for matching, ambiguity and test-classification rules.

The scope selector offers operational, confirmed test, unreviewed and all records. Operational includes unreviewed records and excludes only explicitly confirmed test records. Scope applies before totals, pipeline aggregation and pagination; a source identity does not prove an exact order or grant source-record access.

## Available operations

`GET /api/admin/crm` provides paginated contacts, leads, orders and tasks, with literal search, filtered list totals, current global summary counts and recorded lead pipeline stages. `GET /api/admin/crm/contacts/[key]` provides contact history, tasks and notes, capped at 100 items per section with explicit truncation flags. Exact source URLs open the corresponding order or quote ID in the existing dashboard.

`GET /api/admin/crm/tasks/[id]?scope=...` opens one exact UUID within the selected data scope and returns `{ task, checkedAt, scope }`. A missing or filtered task returns 404; it never falls back to a nearby table row. The dashboard accepts `?contactKey=...` and `?taskId=...` links and verifies returned identity before opening a detail or editor.

Authenticated administrators can create manual contacts that are not already represented by matching source email/phone data, assign a CRM owner, add notes, create follow-up tasks and update task status, ownership, title and due time. Manual contact creation requires a name and valid email or phone. Task owners must be active sales/support staff from the real directory. CRM ownership does not automatically change source-record assignments, and limited staff access remains governed by the existing assigned-record workspace.

Task updates accept `expectedUpdatedAt` for stale-edit detection. A task source reference must belong to its selected contact. Task, note, manual contact and owner changes are committed with a `crm_events` audit row in the same transaction. The actor comes from the server session. Audit details contain record references and state/owner changes, not note bodies or freeform customer text. An unavailable audit table rolls back the mutation. An uncertain commit response requires refreshing the contact and task lists before retrying.

The CRM does not send email, SMS or calls, approve refunds, change order status, or rewrite lead records. Lead/order pipeline changes use the existing audited follow-up surfaces. USD amounts use the same major units as the source commerce records; recorded paid/shipped/delivered totals are not reconciled accounting revenue. An overdue task means its saved due time has passed, not that a contractual service level was breached.

## Tags, call outcomes, callbacks and snooze

The contact dialog has four additions, all stored in the same PostgreSQL database and written through the same audited transactions as notes and tasks.

Tags are short shared labels (1–40 characters: letters, digits, spaces and `& ' + . / _ -`). Adding a label reuses an existing tag regardless of letter case, and the workspace holds at most 200 distinct tags. Tags attach to the contact key, so a contact's earlier alias keys keep their tags after matching. The contacts list has a tag filter. Adding or removing a tag writes a `crm_tag_history` row and a `tag_added`/`tag_removed` audit event.

Logging a call records an outcome (answered, voicemail, no answer, callback requested, interested, quote requested, not interested, wrong number, closed) and an optional note of up to 4,000 characters. A callback can be scheduled in 15, 30, 60 or 120 minutes, tomorrow at 10:00, or at a chosen local date and time, in a chosen time zone; it creates an ordinary open CRM task for an active sales or support owner. A "callback requested" outcome requires a callback. Logging a call does not place a call or contact the customer; the audit records `customerContacted: false`.

An open task can be snoozed by the same presets (not a custom time). Snoozing requires the task's current `updatedAt` and returns 409 if the task changed or is no longer open.

Every task creation, update, snooze, completion, cancellation and reopening writes a `crm_task_history` row with the previous and new due time and status. The dialog shows tag changes, calls and task changes newest first as an activity history.

API actions: `POST` with `add_tag`, `remove_tag` or `log_call`, and `PATCH` with `snooze_task`. All use strict schemas; times are resolved on the server, and custom times in a skipped daylight-saving hour, more than a minute in the past, or more than 366 days ahead are rejected.

## JustCall click-to-call and call history

The contact dialog has a JustCall section. **Call in JustCall** opens the official JustCall dialer (`https://app.justcall.io/dialer?numbers=+…`) in a new tab with the contact's number. The person places the call in JustCall; the CRM never dials, texts or emails a customer.

**Sync JustCall calls** posts to `POST /api/admin/crm/contacts/{key}/justcall` (CRM administrators only, same origin, `{ "scope": "operational" | "test" }`). The server collects the contact's phone numbers (the contact record plus its matched source records), normalizes them to digits with a country code (a 10-digit number is read as US/Canada), and checks at most three numbers with `GET https://api.justcall.io/v2.1/calls?contact_number=…`, two pages of 100 calls each. Only calls whose customer number equals the checked number are saved; others are counted as unmatched. Pagination links are followed only on the same JustCall endpoint, responses are capped at 2 MiB, and each request times out after 12 seconds.

Saved calls go in `crm_justcall_calls`, keyed by JustCall's call ID, with direction, type, disposition, agent, JustCall line, time (UTC) and duration. Call notes, recordings, transcripts and AI data are not copied. Syncing again updates calls in place. Each sync writes one `justcall_synced` audit event with the numbers checked and the matched, new and unmatched counts, and `customerContacted: false`. The dialog lists the latest calls and adds them to the activity history.

Sync needs `JUSTCALL_API_KEY` and `JUSTCALL_API_SECRET` (the same variables the Phone & email page uses) and a JustCall Team plan or higher. Without them the button is disabled and the section says JustCall is not connected; requests return 503 `JUSTCALL_NOT_CONFIGURED`. Other responses: 409 `JUSTCALL_NO_NUMBER` when the contact has no usable number, 429 `JUSTCALL_RATE_LIMITED`, and 502 `JUSTCALL_FORBIDDEN` or `JUSTCALL_UNAVAILABLE` for rejected credentials or provider errors. JustCall keeps about three months of history.

The request format follows JustCall's v2.1 documentation and is covered by local fixtures only; check one sync against the live account after adding the variables.

## Manual contact editing

Contact rows and detail expose `origin: manual|source|mixed`, `manualId`, `manualUpdatedAt`, and `manualValues`. `manualValues` is the actual saved manual profile, including its exact PostgreSQL microsecond version. It is null for a source-only contact or a group without one unambiguous manual record. Displayed contact email/phone can fall back to order/lead data; those fallback values are not silently copied into the manual edit form.

An explicit save uses:

```json
{
  "action": "update_contact",
  "id": "the-manual-contact-uuid",
  "expectedUpdatedAt": "the-exact-manualUpdatedAt-value",
  "patch": { "name": "Corrected name", "company": "Corrected company" }
}
```

The strict PATCH schema accepts only name, email, phone and company changes. The complete saved profile must retain a name and a valid email or phone. The server derives the current administrator identity, acquires the shared CRM matching lock, and then rechecks the owner credential version or the individual staff member's active status, All access, role, email and credential version on the same transaction client. The mandatory version rejects stale saves even when two updates differ only within one millisecond.

The manual UUID and stored contact key never change. The original key remains the history anchor for notes, tasks and CRM ownership. Exact matching can subsequently attach source records to that anchor using current email/phone evidence; conflicting manual anchors require review. An email/phone already belonging to another source identity, manual contact, or reserved historical contact key returns `CRM_IDENTITY_CONFLICT` instead of merging records. A manual record already redirected to a different canonical contact returns `CRM_IDENTITY_REVIEW_REQUIRED`, so editing cannot silently split existing history.

The successful response contains the refreshed contact and actual saved `manual` profile, `changed`, `sourceRecordsChanged: false`, and `rekeyed: false`. A no-op does not advance the version or add a duplicate audit event. Changed values and their metadata-only audit commit together. Audit failure rolls the edit back; a lost commit acknowledgement requires a refresh. Reusing the old version after a committed save returns a stale conflict rather than performing a second edit.

Source-only names, emails, phone numbers, order amounts and lead values remain read-only in CRM. Their exact source links remain available. This feature does not update customer account credentials, source orders, source leads, or external systems, and it needs no additional table or migration beyond the existing CRM/matching/authentication schemas.

## Setup and verification

Review `scripts/crm.sql` and run `pnpm run migrate:crm` against the intended database after its existing commerce and staff schemas are ready. The migration creates only manual-contact, task, note, contact-owner and CRM-audit tables. It does not migrate or alter the original orders/leads. Missing required storage yields a useful 503 response instead of invented empty data.

Apply `pnpm run migrate:crm-activity` (reviewed SQL in `scripts/crm-activity.sql`) for tags, call outcomes and task history. It only adds tables and indexes. Until it runs, the CRM still loads with no activity shown, and creating or updating tasks still works without history rows, but adding tags, logging calls and snoozing return the 503 storage error.

Apply `pnpm run migrate:crm-justcall` (reviewed SQL in `scripts/crm-justcall.sql`) for JustCall call history. It only adds one table and an index. Until it runs, the JustCall section says storage is not set up and sync returns the 503 storage error; click-to-call still works.

Also apply `pnpm run migrate:crm-sync` after the commerce, CRM, live-chat and order-operations schemas are ready; its classification and matching storage is required for scoped reads. No record is automatically classified or imported by that migration.

Apply the staff-access migration before granting all-access staff admission to this workspace. Runtime CRM handlers do not run migrations. All API responses are private and uncached; mutation requests require the current administrator session, same origin, bounded JSON and strict schemas. No live database operation or customer message is part of the local test workflow.

Focused local regressions cover the real SQL projections and mutations, source/manual field distinction, exact task identity/scope, microsecond stale versions, concurrent contact claims, history preservation after subsequent sync, explicit test separation, audit rollback, uncertain commit handling and owner/staff access revoked while a lock is pending. These are local behavioral checks, not evidence that a production migration or deployment has run.
