# AUAPW staff CRM, assistant and team workflow release

Build: `2026.11.29-cloudflare.3`  
Target: existing Cloudflare Worker `auapw-admin-preview`  
Application: <https://auapw-admin-preview.jolly-poetry-b8b3.workers.dev/admin>  
Release status: **deployed and verified** on November 29, 2026 at **01:47:03 IST** (November 28, 20:17:03 UTC). All traffic is served by version `a7c54f4e-7289-4240-b6c3-293f562d5a63`; deployment `041fdc3c-d67b-4dce-bd4a-e76dd76a97b9`.

## Open the correct portal

Use the native Cloudflare portal above and choose **Email & password**. The existing staging application's password-setup success link can lead to its older console, which does not contain these native Worker features. The sign-in service and staff accounts remain shared with the existing staging authentication service.

The requested test account, `auapworld@gmail.com`, was checked during release preparation: it is active, has the Sales role, and has completed required password setup. Its earlier invitation was already sent and used. This release does not create a second account, reset its password or send another invitation.

| Workspace | Native portal route |
|---|---|
| Dashboard | `#/admin/dashboard` |
| My CRM | `#/admin/my-crm` |
| AUAPW Assistant | `#/admin/assistant` |
| Leads | `#/admin/crm` |
| Orders | `#/admin/orders` |
| Buying & Support | `#/admin/handoffs` |
| Department routing, administrator only | `#/admin/departments/settings` |
| Calls & email | `#/admin/communications` |
| Team & users, administrator only | `#/admin/users` |
| Recorded activity | `#/admin/reports` |

The existing `#/admin/departments` route continues to open the department assistant overview.

## Staff assistant

Sales, Staff, Manager and Admin accounts can use private saved conversations. The workspace includes general chat, email drafting, rewriting and follow-up modes, with professional, friendly and concise tones. Each conversation retains its selected provider and optional lead/order context. The limits are 4,000 characters per message, 20 turns per conversation and 50 conversations per account identity. All providers share the existing daily assistant budget.

The built-in AUAPW Assistant uses the existing configured AI binding. OpenAI and Claude adapters are implemented, but an external provider is selectable only when its server-side API key and explicit compatible model are configured. A configured provider is not labeled as having passed a live connectivity test. There is no automatic fallback or paid external retry.

| Provider | Required server configuration | Release configuration |
|---|---|---|
| AUAPW Assistant | Existing `AI` binding | Connected; a bounded synthetic email draft was verified with the live model |
| OpenAI | `OPENAI_API_KEY` secret and `OPENAI_CHAT_MODEL` | Not configured |
| Claude | `ANTHROPIC_API_KEY` secret and `ANTHROPIC_CHAT_MODEL` | Not configured |

An optional `CHAT_DEFAULT_PROVIDER` can select an available provider; the built-in assistant is the default when available. Keys belong in secure Worker configuration, never a customer record, browser field, chat message or source file. External models must support the adapter's structured JSON response format. Official API references are [OpenAI Chat Completions](https://developers.openai.com/api/reference/resources/chat/subresources/completions/methods/create) and [Claude Messages](https://platform.claude.com/docs/en/api/http/messages/create).

**Ask about this lead/order** supplies a bounded, redacted snapshot of its permitted status, vehicle/part and amount fields. It is not a search across all business records. Current ownership and permitted department handoffs govern context access. Reassignment removes former-user context access, and relevant record changes hide outdated answers. Published guidance is checked again before a reply is retained. General knowledge may be discussed, but live web browsing and external tools are not enabled.

Emails remain drafts until the staff member reviews and sends them through their email application. The assistant cannot take payments, refund, purchase parts, alter accounts or send customer messages. Private assistant conversations and internal record conversations are separate features.

## Buying, Support and internal conversations

An administrator selects current **Staff-role** accounts in **Department routing**, separately for Buying and Support. Sales accounts remain the sales owners. An account can be a member of both departments when appropriate.

The current Sales owner or a manager opens **Team & deal** on a lead/order, reviews **Close deal & prepare handoff**, and confirms the handoff note. One atomic operation marks the internal workflow confirmed and creates exactly one Buying task and one Support task. Sales keeps the native workflow assignment. The operation does not charge the customer, change the source commerce order, reserve inventory or place a supplier purchase.

Eligible online, available department members receive queued tasks through fair rotation. Without an eligible member, the tasks remain in the department queue. Members can claim permitted unassigned tasks. Task status moves **Queued → In progress → Completed**. Department changes revoke access and requeue unfinished tasks whose owners have been removed. Completed tasks are retained.

The same workspace contains an internal record conversation for the current Sales owner, permitted Buying/Support colleagues and managers. Messages are saved with author and date/time. The panel shows the latest 50 saved messages; each message permits up to 2,000 characters. This is a record conversation, not a general company direct-message application. No external email or customer notification is sent by an internal message.

Department-only Staff can inspect the complete permitted fields in this workspace. Context inspection from their assistant conversation uses the same permission-checked workspace.

## Availability, assignment and presence

Individual Sales and eligible Staff can opt in using **Available for new work**. Presence is separate: an individual account may be online while unavailable for new assignments. Administrators and managers also maintain presence, but do not enter the Sales assignment rotation through this switch. Shared-key sign-in does not appear as an individual person.

The portal refreshes presence while visible, normally every 60 seconds. A lease expires after five minutes without a refresh. **Team & users** shows green/red online status, last seen, last recorded open, last recorded edit, and recorded open counts. The displayed status is a snapshot at the most recent refresh. Unavailable storage is shown as unavailable, rather than inferred as offline.

Automatic Sales routing considers eligible new, unassigned leads/orders from its activation time and eligible unassigned manual entries. It preserves existing source-order owners, OPS assignments and reviewed work. Buying/Support members are excluded from generic Sales routing. Assignment receipts prevent routing the same record twice, and bounded scan cycles avoid skipping records with equal timestamps or late arrivals. Routing runs separately from assistant queue processing so it can continue when AI automation is paused.

## Sales fixes, personal CRM and communication tools

Columns now change in place without discarding the selected record or interrupting search. Record notes, workflow selections, assignment and assistant instruction drafts survive drawer-tab changes. Manual lead/order forms capture browser autofill and retain the original request during uncertain-save recovery. Links to newly created records clear stale month/ownership filters so the new record can be found.

My CRM provides record-linked follow-up tasks with due dates, type, status and notes. Personal settings hold the user's display name, signature, preferred email application, JustCall email and line label. These are preferences, not provider credentials. Current assignment governs limited-role follow-up access and mutation receipts.

The JustCall action opens the official dialer with a reviewed number. Users sign in to JustCall and start the call themselves. This follows the [official JustCall dialer guide](https://developer.justcall.io/docs/justcall-dialer-setup-guide). Call-history/API synchronization and webhook ingestion are not activated by this release.

The email workspace supports reviewed drafts, copying and the user's system email application, with Gmail/Outlook application links. Inbox synchronization, OAuth mailbox connection and server-side sending remain unconfigured. A personal signature can be saved and included in reviewed drafts.

## Monthly financial dashboard

The dashboard provides This month/Last month comparisons and animated charts, using the portal's Asia/Kolkata calendar. Current-month comparisons use the matching elapsed portion of the prior month; a full prior-month view is separately available. All 13 record lists also support creation-month filters and Assigned to me.

Managers/administrators see business-wide metrics. Sales and Staff personal metrics use their **currently assigned** orders and are labeled accordingly; historical reassignment does not create an immutable commission ledger. The inherited role permissions on original source workspaces are separate from these personal metrics. Manual records, personal CRM, record chat and department collaboration have their specific assignment rules.

Revenue uses recorded paid orders and their paid date, excluding tax. Refund cash uses the recorded refund ledger/date. Order counts and status charts are distinct from paid revenue. Manual orders start New/Unpaid and are not presented as collected revenue.

Managers/administrators can record actual purchase, shipping and other costs with revision and receipt protection. **Known-cost order margin** is calculated only where the required actual costs and refund/tax treatment can be verified. Missing costs remain unknown. Catalog cost is not substituted. Negative known-cost margin can be shown as a loss; refunds are separately labeled and are not automatically treated as total business losses. These figures do not include every operating expense and are not claimed to be full company net profit.

Animations respect reduced-motion preferences and the global pause/resume control. Charts use real returned values; no illustrative revenue or invented profit data is inserted into the live dashboard.

## Marketing source and activity

Leads/orders show marketing source, campaign and attribution evidence. A captured `page` or `popup` source is labeled Website form or Website popup. It does not establish Google, Facebook or another advertising platform. Existing live source data did not contain usable campaign/click attribution; blank or absent evidence remains Unknown / not captured.

The current owner or a manager can record a supported platform, campaign and medium in Team & deal when evidence is available. Staff-entered attribution is labeled and audited. Supported platform labels include Google Ads, Google search, Facebook, Instagram, TikTok, Bing, Email, JustCall/phone, Referral, Website and Other. This release does not retrospectively reconstruct ad attribution or configure advertising-provider webhooks.

Record lists include recorded opens and last open/edit dates and users. Administrators/managers can inspect per-user activity on a collaboration record; limited users see their own activity scope. Counts represent recorded portal openings, not every mouse click, attention, phone call or confirmed sale. Historical activity from other applications is not invented. Dates are displayed in India Standard Time.

## Verification and release boundaries

The release gate passed 644 native Worker tests, including backend, UI, permission, concurrency, actual Worker route and packaging cases. The final compiled UI subset passed 264 tests. Build, 33-module JavaScript syntax check, exact asset embedding and Worker lint passed with zero lint errors/warnings. These are overlapping suites, not additive counts.

Measured D1 statement budgets remained below 50: interactive availability plus two generic assignments 41; full inherited-guidance record chat 41 backend statements; close-deal handoff 24; administrator department settings 15; department queue with two assignments 12; idle scheduled scans 20. Queue deliveries process one message per invocation and retry excess batch messages.

No authenticated live customer mutation, real cost entry, customer message, phone call, supplier purchase or external OpenAI/Claude inference was performed during verification. The built-in live AI smoke check used synthetic text only. Local tests used controlled fixtures.

Full authenticated browser layout verification was not completed: local Chromium was unavailable, and automatic approval review rejected exporting the full portal source to the screenshot service. That action was stopped without bypassing the rejection. The compiled-shell checks are not represented as full browser screenshots.

Five additive schema files introduce the new OPS storage: chat, dashboard costs, routing/presence, CRM and collaboration. They do not migrate the storefront or identity database. The existing Worker bindings, queue and scheduled trigger are preserved. Deployment requires no Vercel project. The Next.js storefront and its broader account/commerce workflows remain a separate deployment scope.

The [deployment receipt](../tools/auapw-operations-worker/release-20261129-sales-crm.json) records the live version, deployment time, source commit, schema results, package hashes and endpoint verification. Implementation source is commit `7cd0b7c16062bd8a514b7896feb885def991c52a`. The live health endpoint reports this exact build. All eight checked private endpoints require sign-in without returning private records. The live sign-in page was visually inspected, and the public Trustpilot links remained available. All 19 new OPS tables were verified after the five additive migrations. The release was deployed from the PR #310 branch before that PR was merged.

## Status after release

[PR #310](https://github.com/ALLUSEDAUTOPARTSWAREHOUSE/Allusedautopartwarehouse.com/pull/310) was merged into `main` on November 29, 2026 at 04:27:57 IST (November 28, 22:57:57 UTC), about two hours and forty minutes after this deployment, as merge commit `315b2fc67518492cca1b7dec289242d73b1c6352`. The deployment receipt now records both facts: the PR was not merged when this build was deployed, and it has been merged since.

This build is no longer the live version of `auapw-admin-preview`. A later Worker deployment on November 30, 2026 serves build `2026.11.30-communications.1`. The verification results above describe `2026.11.29-cloudflare.3` only.
