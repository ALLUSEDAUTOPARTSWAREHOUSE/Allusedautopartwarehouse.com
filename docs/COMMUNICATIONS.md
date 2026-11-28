# Phone and email inside the admin dashboard

`/admin/communications` provides the JustCall call index and the existing Resend email platform in the AUAPW dashboard. It uses the current owner or live All-access staff session. Limited staff cannot inspect the company-wide communications index. The connection screen reports configuration presence, the last successful check, provider status and exact next-page cursors. An unavailable provider is not displayed as an empty inbox.

## JustCall

Configure `JUSTCALL_API_KEY` and `JUSTCALL_API_SECRET` in the server environment. Both are required. Authentication follows JustCall's API-key-and-secret header, and requests use the fixed `https://api.justcall.io/v2.1/calls` endpoint. The workspace lists call ID, UTC time, contact, number, assigned agent, business line, direction, outcome/disposition and duration. Each page requests 20 records.

This is a call metadata index, not a recording or transcription import. AI data, recordings, transcripts and internal call notes are excluded. JustCall documents its available history window and pagination behavior; the dashboard does not claim an exhaustive lifetime archive. Pagination reserializes the allowed provider page/last-call fields and never follows an arbitrary returned URL. No call, SMS or webhook subscription is created by this integration.

References: [authentication](https://developer.justcall.io/reference/authentication), [list calls](https://developer.justcall.io/reference/call_list_v21), [call object](https://developer.justcall.io/docs/justcall-call-object).

## Resend email

The application already uses Resend for sending email. The new workspace reads sent-message metadata, verified-domain status, and optionally received-email metadata from that same provider. It is not a Gmail or Outlook mailbox connection.

`RESEND_READ_API_KEY` is an optional separate server-side credential for these reads. When absent, the reader uses `RESEND_API_KEY`; that key must have the provider permissions required by the requested endpoint. A sending-only key may be rejected for administrative reads. A rejected key produces an honest connection error without exposing the raw provider response. Existing sending keeps using `RESEND_API_KEY`.

Set `EMAIL_FROM` or `RESEND_EMAIL_DOMAIN` to the intended custom sender after domain verification. The interface labels a test sender explicitly. Domain configuration presence does not prove verified DNS or successful delivery; the domain read shows the provider's returned status.

Received-email indexing is disabled unless `RESEND_RECEIVING_ENABLED=true` and receiving has actually been configured in Resend. Enabling this flag does not create mailbox routing or change DNS. Email rows include only ID, sender, recipients, subject, time and the returned last event. Bodies, attachments and BCC are not imported. Provider acceptance and delivery events must retain their exact meaning.

References: [sent-email list](https://resend.com/docs/api-reference/emails/list-emails), [received-email list](https://resend.com/docs/api-reference/emails/list-received-emails), [domain list](https://resend.com/docs/api-reference/domains/list-domains).

## Request and release boundaries

`GET /api/admin/communications` reads safe configuration flags and links without contacting either provider. A strict same-origin JSON `POST` selects one of `calls`, `sent`, `received` or `domains` and an optional cursor. The server enforces the current administrator session, a 2 KiB body limit, fixed provider origins, no redirects, request timeouts and bounded responses. API credentials never enter browser code or response data.

This workspace sends no messages or calls. Automatic shipment emails are a separate, explicitly enabled outbox workflow documented in [FULFILLMENT.md](./FULFILLMENT.md). No real JustCall or Resend account operation was executed by the local regression tests. After deployment, an authorized operator must validate the intended account and sender using actual connection checks.

Run `node --test scripts/communications.test.cjs scripts/communications-ui.test.cjs` for mocked provider, authorization, pagination, privacy, unavailable-state and interface behavior coverage.
