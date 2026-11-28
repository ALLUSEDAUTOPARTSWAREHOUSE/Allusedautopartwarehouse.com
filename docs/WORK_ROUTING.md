# Staff availability and automatic work assignment

This dashboard can assign unowned leads, orders and support chats to eligible staff who have chosen **Available**. The feature uses individual staff accounts, existing source records and recorded assignments. Automatic routing is off after migration until an administrator enables it at `/admin/work-routing`.

## What makes a person available

A person must have an active staff account, a supported department role, a current staff session and an explicit Available preference. At least one of their browser tabs must also be visible, have sent a heartbeat within **90 seconds**, and report local interaction within **5 minutes**. The widget sends a heartbeat every **30 seconds**. A new preference defaults to Away.

The server distinguishes Available, Away, Hidden, Idle, Expired, Ineligible and Inactive. These are browser-presence signals, not proof of work or a productivity measurement. The client sends a random tab ID, monotonic sequence number, visibility and the age of its last interaction. It does not send screen contents, pressed keys, pointer coordinates, URLs or customer content.

Tabs are independent. One hidden tab cannot erase a different active visible tab. A request must have a sequence strictly greater than the stored sequence for that tab; an older request cannot restore visibility or change the availability preference. Routine heartbeat requests cannot change Available/Away. Each widget mount uses a new tab ID. At most 20 tabs with heartbeats inside the 90-second window are accepted per staff account. Older tab rows remain sequence tombstones until the account's next 24-hour cleanup, without consuming that cap.

Each accepted heartbeat stores the server-validated session version, expiration, email and role. A password/access change or account deactivation invalidates routing eligibility through live credential and account checks. The server never derives permissions or identity from the heartbeat body. Both Limited and All access staff can be eligible for their actual department; the shared owner account is not a routable staff identity.

## Routing rules

| Work type | Eligible department | Actionable source statuses | Assignment storage |
| --- | --- | --- | --- |
| Lead / quote | `sales_agent` | `new`, `contacted`, `quoted` | Existing `followup_assignments`, type `quote` |
| Order | `sales_agent` | `pending`, `reserved_pending_fitment`, `confirmed`, `paid`, `shipped` | Existing `followup_assignments`, type `order` |
| Support chat | `support_team` | `open` | New `chat_assignments` |

Routing considers only unassigned source records. It never overwrites an existing owner, including one who is Away or inactive. Existing manual assignments remain valid. Administrative reassignment continues through the relevant source workspace.

A sweep selects the oldest actionable source records by creation time, then record type and record ID for stable ordering. It skips departments with no eligible person, so an unavailable sales team does not prevent an available support team from receiving chats. For each record it selects the eligible person with the lowest combined active order, quote and chat workload. Ties go to the person whose latest assignment is oldest, then to the stable staff ID. Workload is updated after each successful claim in the same batch.

A database advisory transaction lock serializes routing sweeps. Source-row locks recheck that each record is still actionable. Unique assignment keys and `ON CONFLICT DO NOTHING` preserve manual or previously saved owners. Each new assignment and its audit event commit together; audit failure rolls the entire batch back. The main admin view shows unassigned backlog and global eligible-user counts. Backlog is not reported as successfully assigned when there is no eligible person.

## Triggers and limits

| Trigger | Timing | Maximum claims |
| --- | --- | --- |
| New quote | After its source insert commits | 1, exact new record |
| New order | After the order and items transaction commits | 1, exact new record |
| New support conversation | After the initial conversation/message writes finish | 1, exact new conversation |
| Active staff heartbeat | After the successful HTTP response | 5 per sweep |
| Enabling routing | After settings save and response | 5 per sweep |
| Administrator's Run sweep control | Authenticated request | 20 |
| Protected fallback cron | `/api/cron/work-routing`, daily at 13:25 UTC | 20 |

Primary assignment uses new-record hooks and active heartbeats. The daily job is a fallback and does not provide a real-time service guarantee. All triggers still require routing to be enabled and a currently eligible staff member. Source creation does not fail because background routing is unavailable; the source record remains in the real backlog for a later eligible sweep. The source hooks use Next's `after()` and do not leave untracked promises running outside the request lifecycle.

The admin staff display contains up to 500 profiles and reports the full count plus a truncation flag. Eligible-user totals are computed globally, independently of that display limit. Recent routing events are capped at 50 and cover routing assignments, not a reconstructed history of older manual assignments. The availability response includes an `assignmentVersion`; the widget refreshes its workspace when that version changes.

## Staff support chat

Limited support staff can use `/staff/support?chatId=<conversation ID>`. Every index, detail and mutation request verifies a live support session and its exact chat assignment. All access support staff can also open the corresponding conversation in `/admin/chats?conversationId=<conversation ID>`.

The index returns customer name, conversation state, unread state, source timestamps and the assignment time. It excludes customer email, guest identity and page tokens. Details return the latest 100 messages in chronological order, with an explicit truncation flag. GET requests are read-only. The UI calls the explicit `mark_read` action when a person opens a conversation; this records `chat_opened` with the actual staff identity. A status change records `chat_status_saved`.

Human replies use a UUID request ID as the persisted message ID. A separate receipt binds that request to the staff account, conversation and hash of the exact reply text. A retry with the same request and text returns the existing result without sending a second chat message. Changing the conversation or text under the same ID returns a conflict. If the commit response is lost, the UI must preserve and retry the original request and text instead of inventing a new ID. Message, unread state, receipt and audit event are one transaction. No reply body is copied into the routing audit.

This is a human-operated, assigned chat workspace. Routing does not send email, SMS, call a customer, generate a bot reply or give the AI an automatic messaging tool.

## API contracts

The client-safe types and validators are in `lib/work-routing-policy.ts`.

- `GET /api/staff/presence`: current preference, effective reason, heartbeat/interaction times, active assignment counts, assignment version and policy intervals.
- `POST /api/staff/presence`: `{action:'heartbeat', tabId, sequence, visible, interactionAgeSeconds}` or `{action:'availability', availability:'available'|'away', tabId, sequence, visible, interactionAgeSeconds}`. Interaction age may be `null` when no local interaction is known. The response has the same shape as GET.
- `GET /api/admin/work-routing`: settings, bounded staff list, global eligible totals, real unassigned backlog and recent routing assignments.
- `PATCH /api/admin/work-routing`: `{enabled:boolean, expectedUpdatedAt?:ISO timestamp}`. A stale timestamp returns 409. Returns the updated overview.
- `POST /api/admin/work-routing`: `{action:'sweep'}`. Returns actual claims and the batch limit.
- `GET /api/staff/chats?status=open|closed|all&page=1&pageSize=25`: assigned conversation index, with server pagination and a maximum page size of 50.
- `GET /api/staff/chats/:id`: assigned conversation and the bounded message history.
- `POST /api/staff/chats/:id`: `{action:'reply',requestId,body}`, `{action:'mark_read'}`, or `{action:'set_status',status:'open'|'closed'}`. Returns `{saved:true,duplicate,messageId,checkedAt}`.
- `GET /api/cron/work-routing`: requires the exact Bearer `CRON_SECRET`; missing configuration or scheduler-like headers alone do not authorize it.

Browser mutations require same-origin JSON and a bounded request body. Unknown fields and client-supplied actor IDs are rejected. Replies are limited to 2,000 characters. Responses are private and not cached. Storage failures return an explicit 503, with no fabricated empty workload or successful assignment.

## Migration and verification

Apply the existing staff-access and live-chat migrations first, together with the application's lead/order source schema. Review `scripts/work-routing.sql`, select the intended database through the deployment's protected `DATABASE_URL`, then run `pnpm run migrate:work-routing`. The migration adds presence, settings, chat-assignment, reply-receipt and routing-event storage. It preserves existing source records and follow-up assignments. No runtime request executes this migration.

The deployment needs `CRON_SECRET` for the fallback cron. Enabling automatic routing is a separate authenticated action after storage is ready. Staff must choose Available themselves.

Local service regressions cover default-off behavior, multi-tab presence and sequence races, idle/TTL states, reload tombstones, credential revocation, role restrictions, least-workload selection, concurrent unique claims, preserved manual owners, transactional audit rollback, global eligible counts beyond the display cap, scoped chat reads, duplicate/unknown reply recovery, request-origin validation and mandatory cron authentication. Source hooks are also checked to follow committed source writes. These tests use isolated SQLite fixtures with narrow PostgreSQL syntax translations and mocked runtime dependencies; they do not change real users, assignments, provider accounts or messages.
