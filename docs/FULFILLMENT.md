# Shipment tracking and customer notifications

The existing admin dashboard includes `/admin/fulfillment`. Admin order cards and assigned sales order cards have a **Shipment tracking** panel. The support workspace also includes an assigned shipment index. Owners and staff with a current **All access** grant can use all orders; limited sales/support staff can read and update only current assignments. Limited developers cannot access shipment/customer records.

## What a saved tracking update does

An authenticated operator enters a carrier, tracking number, shipment state and optional customer-visible note. The database transaction writes an immutable manual shipment event, updates the current shipment pointer, writes a `tracking_saved` record-activity event with the operator's individual identity, and creates one notification job. An unavailable audit store rolls the whole change back. Saving a tracking number never infers payment or independently verified delivery, and does not overwrite the order's financial/business status.

Client request UUIDs make retries idempotent. The previous event ID prevents a stale form from overwriting another operator's update. Identical current details do not create duplicate events or emails. A monotonic database sequence orders events correctly even when timestamps tie. New updates cancel older unsent jobs for the same order.

The customer dashboard shows the signed-in customer's own shipment history. Guest customers can view tracking through the existing private invoice token URL. Limited staff invoice access is also checked against the live assignment before the invoice is loaded. Responses exclude internal actor fields, notification snapshots, recipient addresses and invoice tokens from shipment APIs. Provider tracking links use fixed carrier hosts and encoded tracking numbers; no carrier API or live scan feed is integrated.

## Auto mode

Automatic shipment email defaults to **off** for a new installation. An administrator must explicitly enable it in Fulfillment. Enabling requires the existing `RESEND_API_KEY`, a custom `EMAIL_FROM` or `RESEND_EMAIL_DOMAIN`, a valid public HTTPS origin and `CRON_SECRET`. The configuration check verifies presence and syntax; use Communications/provider settings to verify sender-domain readiness.

When enabled, new saved updates queue a deterministic factual email using the exact saved event. The message identifies the update as a manual staff entry and makes no generated arrival estimate. Every job stores a frozen recipient, sender and message data; it uses `shipment-update/<event UUID>` as the provider idempotency key. Held jobs from before Auto mode was enabled stay held. Disabling pauses new queue claims; an in-flight send can finish.

A successful tracking POST schedules processing of that specific new event using Next.js `after()`. The configured Vercel fallback sweep is `/api/cron/fulfillment` **daily at 13:20 UTC**, protected by `Authorization: Bearer $CRON_SECRET`. No user-agent bypass is accepted. The daily sweep processes at most ten eligible jobs per invocation. Retry timestamps are earliest eligibility times, not promises of execution at that minute. A more frequent authenticated scheduler can be configured after confirming the hosting plan; this change does not assume that five-minute Vercel Cron jobs are available.

Only explicit, retryable **no-send** outcomes, such as a provider rate-limit rejection or a missing sending key before a request was attempted, are automatically retried. There are at most three attempts. A network ambiguity, server ambiguity, missing provider message ID, lost persistence acknowledgment, or expired in-flight lease is marked **needs review** and never automatically resent. Provider idempotency keys have a documented 24-hour retention window; persistent outbox state avoids relying on that window to retry unknown outcomes later. See [Resend idempotency keys](https://resend.com/docs/dashboard/emails/idempotency-keys).

**Accepted** means the provider returned a message ID. It does not prove inbox delivery, reading or customer receipt. Unknown results require reviewing the provider; no blanket “retry unknown” control is included. The admin queue displays exact saved status, attempts and reason codes without exposing message bodies, private links or provider errors. A changed customer email, cancelled order or superseded shipment cancels an unsent message before the next claim.

## Migration and deployment

Apply the reviewed order/followup and record-activity migrations first, then run `node scripts/migrate-fulfillment.mjs` against the approved target database. The additive migration creates fulfillment settings, settings audit events, shipment events, current shipment pointers and the durable email outbox. It preserves any existing Auto mode setting and does not enable email itself.

Deploy the code and configure the protected scheduler after the database migration. Verify sender-domain readiness before enabling Auto mode. No migration, provider send, scheduler invocation or remote Auto mode change is performed by the local implementation/tests.

## Verification

`node --test scripts/fulfillment.test.cjs` runs real SQL through a SQLite compatibility adapter and mocks only session/provider boundaries. It checks assignment scope, unauthorized reads/writes, stale and duplicate requests, transaction rollback, simultaneous saves, individual audit identity, same-timestamp ordering, customer ownership, private invoice access, exact notification targeting, bounded retries, ambiguous-result safety, origin and request-size checks, cron authentication, mail-result classification and deterministic escaped email rendering.
