# Internal CRM matching, test review, and due work

This feature connects the existing AUAPW source records inside the current dashboard. It does not connect an external CRM, import the reference workbook, or claim that screenshots from another implementation establish any record count.

## Actual sources and boundaries

The matching service reads explicit fields from `public.orders`, `public.leads`, `public.crm_contacts`, `public.chat_conversations`, and `public.order_ops_cases`. It never selects order verification/invoice tokens, password hashes, payment credentials, chat messages, or private source notes. A manual contact uses its actual `crm_contacts.id`; a `quote` refers to the existing `leads.id`.

Email and phone are customer-contact evidence. They do not establish which of several orders a customer meant. A case's `order_id` is an authoritative source relationship. Chats can match a contact by their recorded email; no order is inferred from a chat's customer identity. These quote/checkout records do not capture VIN, so the response explicitly returns `vinAvailable: false`. Separate legacy schema declarations for saved vehicles or VIN quotes are not treated as populated, connected evidence.

Source orders, leads, chats, cases, and source-record staff assignments remain canonical. Matching writes only its additive metadata, receipts, runs and events. CRM task/note ownership remains separate from source assignment permissions.

## Matching behavior

- Exact normalized email preserves the mailbox value except surrounding whitespace and case. Email aliases, dots and plus suffixes are not guessed.
- Phone comparison removes formatting and requires 7–20 digits. It does not invent a country code, compare trailing digits, or match names fuzzily.
- A phone-only source can associate with an email identity when that exact phone has one unambiguous email identity across the applicable source records.
- A phone shared by multiple email identities enters review. Different valid emails cannot be merged merely because a telephone is shared, including through a mismatched review request.
- A manual resolution must select a current exact candidate, carry the source fingerprint/current version, and record a reason. A separate explicit order ID is checked against that contact and data scope; it is never selected automatically from email or phone. Existing authoritative case/order relationships cannot be switched.
- An original contact cannot be split into conflicting reviewed identities while leaving its shared annotations ambiguously attached. Correct the source identity or reset the prior review first.
- A changed source fingerprint or changed identity evidence invalidates the stored association immediately. A stale link is not applied to CRM reads while waiting for a later sync. A changed manually reviewed association returns to review instead of silently becoming a new automatic link. A related order is also revalidated against its current contact and test scope.
- Unique old-key aliases retain earlier CRM notes and tasks after a phone-to-email association. Existing CRM source assignments are not rewritten. The detail response identifies both the requested key and the current canonical key so the UI can verify the alias explicitly. Conflicting CRM owners are not resolved by choosing an arbitrary employee; a unique owner can be retained until reviewed.

A sync processes at most 100 pending or stale source records. It selects actual pending evidence instead of advancing a timestamp-only cursor, so equal timestamps and newly conflicting evidence on older records are not silently skipped. Runs report `processed`, `linked`, `ambiguous`, `standalone`, and `remaining`; a bounded run does not imply that the whole database has finished syncing.

## Explicit test classification

`crm_record_classifications` is keyed by `(record_type, record_id)` and stores nullable `is_test`, review reason, version, actor and timestamp.

| Stored state | Meaning |
| --- | --- |
| No row or `is_test IS NULL` | Unreviewed |
| `is_test = FALSE` | Explicitly reviewed as production |
| `is_test = TRUE` | Explicitly confirmed test record |

Only a current full administrator can change that classification. Names, email patterns and example-looking values never automatically exclude a customer. Classification changes do not delete or alter source records.

The default `operational` scope excludes only confirmed test records and includes unreviewed records. Additional scopes are `test`, `unreviewed`, and `all`. The same scope is applied before CRM counts, source pipeline counts, task totals and pagination. A case is excluded when either its own classification or its actual parent order is confirmed test; a production case override cannot undo a test parent.

Analytics uses this same table: `quote` joins `leads.id::text`; `order` joins `orders.id::text`. Missing classification storage is an unavailable state, not permission to silently count every record as verified production. Source-linked tasks follow their source classification; unlinked manual-contact tasks use the manual contact's classification. Tasks with only a virtual, unreviewed contact remain operational and unreviewed.

## Due-work view

The `followups` view combines existing open/in-progress CRM tasks with saved `due_at`, and nonterminal order cases with saved `due_on`. Task deadlines are compared with the current time. A case is overdue after its recorded calendar due date, not at the start of the same date. Actual active owner names come from staff records; no employee or response-time commitment is invented.

This is a factual deadline view. It does not promise automatic customer contact, delivery, a contractual response SLA, or a newly configured escalation workflow. Existing source routing and assignments remain unchanged.

## HTTP and UI contracts

- Existing CRM: `/admin/crm` and `/api/admin/crm?scope=operational|test|unreviewed|all`.
- Contact detail: `/api/admin/crm/contacts/[key]?scope=...`. The response includes `requestedKey` and `resolution: { requestedKey, canonicalKey, alias, reason }`, with `contact.key` equal to the canonical key. The unique alias is derived from current source evidence.
- Exact task detail: `/api/admin/crm/tasks/[id]?scope=...`, with an exact UUID and no fallback record.
- Matching review: `/admin/crm-sync` using `/api/admin/crm/sync`.
- Background sweep: `/api/cron/crm-sync`.

`GET /api/admin/crm/sync` accepts `view=records|runs|events|followups`, `scope`, optional `recordType`, `recordId`, `status`, `q`, and page/pageSize (maximum 50). Record matching status is `unreviewed`, `linked`, `standalone`, `ambiguous`, or `stale`; it is separate from test classification. Candidate details are capped at 20 with an explicit truncation flag. Too many exact candidates cannot be resolved through a truncated list. Event/run views represent complete audit scope, not a filtered operational metric.

`POST` uses a strict action schema:

- `sync`: UUID `requestId`, optional `limit` from 1–100.
- `classify`: request ID, exact source type/ID, `expectedVersion` from `classificationVersion`, nullable boolean `isTest`, and reason.
- `resolve`: request ID, source type/ID, `expectedVersion` from the matching `version`, current `sourceFingerprint`, candidate `contactKey` or null to keep separate, optional explicit `orderId`, and reason.
- `reset_match`: the same matching version/fingerprint envelope and a reason.

Mutations require same-origin bounded JSON. They derive identity from the authenticated session, recheck owner or staff credential/access versions with the transaction client after acquiring the matching lock, and fail closed on unavailable audit/schema storage. No actor fields are accepted from the browser.

Each UUID is bound to the actor and normalized payload. Matching/classification changes, audit and receipt commit together. A lost commit acknowledgement instructs the UI to retry the exact request ID; the saved receipt prevents a duplicate run or mutation. Changed payload or another actor cannot reuse the receipt. Version conflicts require reloading and reviewing current evidence.

Manual CRM contact edits use their immutable manual UUID and exact `manualUpdatedAt` version through `/api/admin/crm`, as described in [NATIVE_CRM.md](./NATIVE_CRM.md). Their stored history key stays unchanged. A unique current manual email/phone anchor is included in matching fingerprints; later synchronization attaches exact source evidence to that stable key instead of rekeying the manual record after a correction. Conflicting manual anchors become ambiguous, and confirmed-test scope remains separate. A previously redirected manual record must be reviewed before editing so existing history cannot be silently split.

## Background operation and deployment

`AUAPW_CRM_SYNC_ENABLED=true` explicitly enables background matching; it defaults off. The scheduled route also requires the configured `CRON_SECRET` bearer authorization. It creates a dedicated `system:crm-sync` audit identity, not an owner or staff session, and rechecks enablement under the transaction lock. Manual authenticated sync remains available independently.

The repository schedule is a daily fallback at **13:40 UTC**. A deterministic request ID for the UTC date makes repeated scheduler deliveries return the same receipt. Each daily run processes at most 100 records, with remaining work reported. Higher frequency or a larger backlog policy requires a separately reviewed schedule/idempotency policy; this code does not claim continuous or five-minute syncing.

Apply the additive migration explicitly after the reviewed target database has its commerce, CRM, live-chat and order-operations schemas:

```sh
node scripts/migrate-crm-sync.mjs
```

The migration creates `crm_record_classifications`, `crm_sync_records`, `crm_sync_runs`, `crm_sync_requests`, and `crm_sync_events`. It performs no data import or source classification. Environment configuration, deployed scheduling and applied migrations remain release prerequisites; development did not run this against a live database or enable the background job.

## Validation

Behavior tests execute the production SQL joins, grouping, scopes, writes and rollback behavior against local SQLite fixtures with explicit PostgreSQL syntax/function adapters. Coverage includes unique phone/email linking, stale-source and shared-phone invalidation, explicit order review, immutable case/order relationships, test filtering before pagination and totals, retained annotations, factual due dates, equal-timestamp bounded runs, actor/payload retry binding, audit rollback, lost commit recovery, owner/staff revocation, missing schema, literal SQL search, origin/body validation and default-off authenticated system sweeps. This validates application behavior locally; it is not evidence of a real PostgreSQL migration, production load performance or a running hosted cron job.
