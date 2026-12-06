# AUAPW master requirements index

Status: requirements baseline, not a deployment receipt. Applies to all admin and employee portal routes, including mobile, manual and imported records. Preserve existing permissions and audit integrity.

| ID | Acceptance requirement |
|---|---|
| CRM-01 | Edit each permitted business field and Edit All; validate, revision-check, audit before/after; protect IDs, payment facts and system timestamps. |
| CRM-02 | Create manual leads, orders and support records with duplicate checks and assignment. |
| CRM-03 | Create, add, remove and filter custom tags with audit history. |
| CRM-04 | Record answered, voicemail, no answer, callback, interested, quote, not interested, wrong number and closed dispositions plus conversation notes. |
| CRM-05 | Schedule callbacks at 15/30/60/120 minutes, tomorrow or custom date/time; explicit timezone, UTC storage. |
| CRM-06 | Snooze, reschedule, complete or cancel callbacks with history. |
| CRM-07 | JustCall click-to-call and verified call history integration; credentials required for sync. |
| CRM-08 | Email drafts and authorized inbox synchronization; no automatic customer sends without approved workflow. |
| ALT-01 | Ring for newly assigned leads. |
| ALT-02 | Ring for newly assigned orders. |
| ALT-03 | Repeat due callback alarm until acknowledged or snoozed. |
| ALT-04 | Notify on customer replies. |
| ALT-05 | Notify on internal messages. |
| ALT-06 | Notify authorized recipients on meaningful record changes and new tasks. |
| ALT-07 | Durable unread history, deduplication, acknowledgment and overdue escalation. |
| ALT-08 | Per-user sound, volume, test sound, desktop permission and mute controls; closed-browser push requires separate configuration. |
| AI-01 | Private internal AI assistant across authorized roles. |
| AI-02 | Permission-scoped lead/order lookup with factual statuses. |
| AI-03 | Index published FAQs, rebuttals and history playbooks; admin-only drafts/uploads/revisions. |
| AI-04 | Cloudflare AI, OpenAI and Claude provider configuration; secrets never in source. |
| OPS-01 | Automatic assignment to eligible available Sales users. |
| OPS-02 | Closed-deal handoff to Buying and Support, preserve Sales ownership. |
| OPS-03 | Verified marketing source and campaign attribution; unknown stays unknown. |
| ADM-01 | Online/offline and availability indicators. |
| ADM-02 | Employee record opens, edits, actors and timestamps. |
| ADM-03 | Call dispositions, missed callbacks, tasks and sales performance reporting. |
| ADM-04 | Manual user creation and invitation delivery tracking. |
| SYS-01 | Persistent database schema, indexes, migrations and rollback plan. |
| SYS-02 | Responsive layouts and consistent navigation on every relevant portal route. |
| SYS-03 | Server-side role/assignment checks, session and CSRF protection, audit integrity. |
| SYS-04 | Build, regression tests, authenticated browser tests, deployment and live read-back before marking complete. |
| COMMS-101 | Staff communications | Customer email, personal AI suggestions and a team message column with shared and individual conversations. |
| DESK-101 | Department operations desk | Sales and support handoffs, reminders, shipment updates and owner reports. |

## Role and route coverage
Admin and Manager: authorized business-wide operations and reporting; admin-only account and knowledge administration. Sales: assigned leads/orders, callbacks, notes, tags, assistant and communications. Buying and Support: assigned department tasks and permitted records, callbacks, notes, tags and assistant. Shared authenticated shell: notification center, audio settings, unread count and personal CRM navigation. Existing and manual records must use equivalent workflows. No broadening of customer data access merely to expose controls.

## Release gate
Each requirement must have a source reference, test evidence, configuration status and live verification result. Unimplemented, credential-blocked, untested and undeployed features must remain explicitly marked pending. This document is not a runtime search index or a database migration.
