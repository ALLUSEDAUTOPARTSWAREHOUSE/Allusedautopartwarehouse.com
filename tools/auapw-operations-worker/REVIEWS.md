# AUAPW reviews workspace

This module adds official customer review links and explicitly requested public-provider review reads to the native operations portal. It does not send review invitations, email customers, alter reviews, reply on a provider, or submit review data to an Assistant.

## Surfaces and authority

| Surface | Behavior | Access |
| --- | --- | --- |
| `/admin/#/reviews/all` | Provider status, available samples and exact review details | Active portal accounts |
| `/admin/#/reviews/google` | Live Google Maps relevance sample, maximum five | Active portal accounts |
| `/admin/#/reviews/trustpilot` | Latest public review page, maximum twenty, unexpired only | Active portal accounts |
| `/admin/#/reviews/bbb` | Official BBB listing and customer links | Active portal accounts |
| `/admin/#/reviews/settings` | Save exact provider identifiers, links, confirmation and public visibility; inspect saved configuration receipts | Administrator role only |
| `/reviews` | Branded public customer links | Public; only confirmed and explicitly enabled links |

Google Maps, Trustpilot and BBB are provider attribution labels. The workspace remains part of the AUAPW portal. Every review table cell opens the exact read-only review record; displayed original text, line endings and source attribution are preserved. Source/author links lead to the corresponding provider. No aggregate count or rating is editable locally.

The server derives permissions from the portal session. The browser cannot supply an actor or override its role. Saved configuration accepts public fields only; it rejects browser-supplied secret/API-key fields. Session loss or a reviews authorization error clears retained forms, history, review content and pending local receipts. Late responses cannot populate a different account's view.

## Storage and recovered identity

Apply `reviews-schema.sql` to the isolated operations database (`OPS`) before enabling the feature. It creates the connection, configuration audit, provider-read receipt and Trustpilot cache tables. It does not modify the preserved staging source database.

The separate `reviews-seed.sql` restores the public Trustpilot listing recovered from the existing staging source:

- Listing: `https://www.trustpilot.com/review/auapw.com`
- Customer review link: `https://www.trustpilot.com/evaluate/auapw.com`
- Public business-unit ID: `6a6515f5c4451f46c7e92bca`

The seed enables this recovered customer link, leaves API retrieval disabled, and records actor `system:source-recovery` / “Existing source recovery.” It records source recovery rather than claiming a new administrator confirmation. It contains no rating, review count, author or review text. Reapplying it does not overwrite administrator changes. Google and BBB remain unconfigured; placeholder links are not treated as verified listings.

If the schema is missing, the portal reports storage unavailable and disables saves/reads. It does not show a false connected state or a fabricated zero-review result.

## Provider configuration

| Provider | Server secret | Required configuration | Actual behavior |
| --- | --- | --- | --- |
| Google Maps | `GOOGLE_PLACES_API_KEY` | Exact Google Place ID, administrator listing confirmation and enabled explicit retrieval | Fixed-host Places API (New) Place Details GET; maximum five reviews ordered by Google relevance |
| Trustpilot | `TRUSTPILOT_API_KEY` | Exact business-unit ID, official listing/evaluate URL, confirmed identity and enabled explicit retrieval | Fixed-host public Business Units details and latest twenty reviews; API access must be available to the provider account |
| BBB | None | Administrator-confirmed official business listing or review link | Link only; no scraping, automated rating retrieval or accreditation claim |

Set API credentials as Worker secrets outside the browser form. Credential presence alone is not proof that a connection works. The UI distinguishes saved links, disabled retrieval, missing credentials, ready-to-check configuration, successful checks and provider errors.

An administrator must confirm that a newly configured listing belongs to AUAPW before enabling it publicly or enabling API reads. Trustpilot API identity is checked against the exact configured business-unit ID and the listing's domain. Official URLs accept only supported HTTPS hosts and paths; server requests never fetch a user-supplied URL.

## Content retention and attribution

Google response content, business name, rating, review count, review authors and review text are never written to the operations database, request receipts or logs by this module. Successful content is returned only to the initiating browser view. Replaying a completed Google read returns its durable operational receipt but no stored content. The UI explains when a new explicit read is needed because that original response is no longer visible.

Google Maps text attribution, author name, supported author profile/image, exact review URI and any third-party attribution are preserved. Unsupported required attribution fails the read rather than silently dropping it. Displayed translated text and original text remain separate. The five-review limit is a relevance sample, not a full review export.

Trustpilot stores only the returned public page and replaces the whole page after each successful read. The cache is bound to the saved connection revision, expires within twenty-four hours, and is deleted by scheduled pruning and ordinary workspace reads after expiry. An open page also removes the sample and selected review at its expiry deadline using a local timer, and rechecks expiry when the page becomes visible again. Navigation and sign-out cancel that timer; it never performs an API call. Expired content is not displayed. This module does not call private Trustpilot endpoints or collect customer email/order information. No rating or language filter is sent. A genuine zero-review business displays count zero and an unavailable rating, rather than a fabricated score or a failed connection.

BBB links remain links. The module does not infer accreditation, rating or review metrics from the presence of a listing.

## Explicit reads, retry and concurrency

Opening or refreshing a reviews page reads only operations metadata/cache. “Load current reviews” is an explicit provider action. Each request has a UUID, exact provider and saved configuration version. The provider read is claimed durably before any external call.

Only one read per provider can hold a running lease. The daily limit defaults to 100 attempted reads for the UTC day; `REVIEW_DAILY_BUDGET` can lower it or raise it to a maximum of 200. These are application limits, independent of provider pricing or quotas. Each provider HTTP request has a ten-second timeout, rejects redirects and accepts at most one MiB of complete JSON. Credentials travel only in provider headers, never in URLs or browser responses.

An uncertain response retains the original UUID and payload. Retrying it checks/reuses the existing receipt and cannot issue another provider read. A sixty-second expired running lease becomes `unknown`; a new read requires another explicit user action. Configuration changes while a provider read is running cause the old result to be discarded. Google content is not persisted to make uncertain responses recoverable.

Configuration saves are atomic with their audit receipts and cache invalidation. They require the current saved version. An uncertain save can recover its exact actor-bound receipt. A stale version or definitive rejection preserves the user's local entries, but requires an explicit reload/discard before a new save. Cancel never saves.

## HTTP contract

- `GET /api/reviews`: connections, operational status, unexpired cached public sample, checked time and storage readiness.
- `GET /api/admin/reviews`: the same plus administrator configuration instructions and the latest twenty immutable configuration receipts.
- `POST /api/admin/reviews`: strict bounded JSON with `intent`, `requestId`, `provider` and `expectedVersion`; `values` is allowed only for `configure`. `load_reviews` does not change configuration. Existing Worker session and CSRF checks remain in force.
- `GET /api/review-links`: only enabled, confirmed public provider links; no keys, private history or review metrics.

These endpoints do not send messages. The public page asks for an honest experience without imposing a positive-rating requirement or incentive.

## Validation

Tests use in-memory SQLite and mocked provider responses. They cover schema/seed-to-UI compatibility, atomic rollback, lost acknowledgment recovery, actor/payload-bound replay, concurrent provider claims, expired uncertain requests, budgets, stale configuration, provider identity/attribution, zero reviews, size bounds, secret redaction, retention, exact text, explicit actions, canceled edits and access loss. No real provider request, account creation, migration or customer message is required to run them.

Relevant official integration references:

- [Google Places policies](https://developers.google.com/maps/documentation/places/web-service/policies)
- [Google Place Details (New)](https://developers.google.com/maps/documentation/places/web-service/place-details)
- [Google Places response schema](https://developers.google.com/maps/documentation/places/web-service/reference/rest/v1/places)
- [Trustpilot Business Units API](https://developers.trustpilot.com/business-units-api)
- [Trustpilot API module overview](https://developers.trustpilot.com/api-module-overview/)

Provider credentials, entitlements and verified Google/BBB identifiers remain deployment prerequisites where not already configured. The tests do not establish a live provider connection.
