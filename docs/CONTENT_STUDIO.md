# Sourced content studio and public parts guides

`/admin/content-studio` is the company’s native content workspace. Full administrators can generate a listing, buyer guide, FAQ or parts enquiry page, inspect the recorded facts, approve the exact draft and then explicitly save or publish it. The shared Intelligence navigation and each product editor link to the studio.

The four views are **Approval queue**, **Create content**, **Demand backlog** and **Response templates**. The queue retains completed, pending, rejected, failed and uncertain runs. Selecting a different run clears the prior actionable selection while the new record loads. A failed read never implies an empty queue or a successfully saved action.

## Source facts and AI boundaries

Listing generation uses an exact catalog brand/slug or inventory listing ID. The source is read through the existing product editor, with a version check before and after structured source reads. A validated existing private draft takes precedence over live values. Its price, stock, quantity, images and other non-copy fields are preserved when generated copy is saved back to the product draft.

Only structured facts are used: recorded brand, model, year, part category, condition and available inventory specifications. A VIN must have exactly seventeen allowed characters; mileage must be a recorded nonnegative integer; warranty terms must be a bounded recorded string. Missing or invalid VIN, mileage and warranty stay null and appear as **Not recorded**. Freeform descriptions and customer messages are not mined for guessed fitment, mileage, warranties or delivery promises.

Templates work without an AI provider. Optional AI mode uses the existing allowlisted model configuration and Gateway authentication. The model selects a small enum-only layout: title order, a set of reviewed sections and tone. It cannot return arbitrary factual prose, call tools, edit source data or publish. The server renders the final copy from source fields and fixed guidance. A supported model name does not prove that the intended account has credentials, credits or model access.

Every output includes a title, SEO title and description, recorded-details section, fitment checklist, further applicable guidance, FAQs and missing-field list. Installer guidance asks for unit and part-number checks; it does not establish compatibility, perform a mechanical diagnosis or replace the installer’s vehicle service information. Generated imagery, stock reservations and dispatch dates are not invented.

## Enquiries to a content backlog

The backlog aggregates the preceding ninety days of existing `public.leads`, using structured make and part-type fields. It shows up to thirty brand/part topics with recorded enquiry counts and last enquiry time. Only explicitly confirmed test quotes are excluded; unreviewed quotes remain included. Missing classification storage makes the source unavailable rather than silently counting everything as production.

Supported topic groups are engines, transmissions, starters, alternators, sensors, transfer cases, differentials and other parts. The chosen brand must exist in the company’s brand directory. A guide request can use thirty or ninety days and must have at least one operational enquiry in that window. Counts describe recorded requests, not unique customers, market demand or inventory. Topic links use the existing quotes search; they are a brand search, not a claim that one link contains the complete grouped population.

Guide copy presents a request checklist and the known brand/part topic. It does not publish the internal enquiry count or customer information. The backlog and queue are also available to the admin assistant through the read-only `getContentWorkReport` tool. That tool cannot generate, approve, publish or send anything.

## Review, product handoff and publication

1. **Generate:** save a durable request receipt and source snapshot before any provider call. The default engine is Template. AI is an explicit selection.
2. **Review:** inspect source facts, missing fields, generated copy and the original source. Enter a reason, then approve or reject the current revision.
3. **Product copy:** Save product draft sends only title and description changes into the existing product editor’s private draft. It keeps the exact prior non-copy values. Publish the reviewed product through that editor’s existing publish control and audit.
4. **Guides, FAQs and enquiry pages:** Publish page stores an approved public snapshot at `/parts-guides/[run-id]`. Unpublish page hides it again. The `/parts-guides` index paginates only currently visible snapshots, and the storefront footer links to that index.

Approval and new publication require current source evidence. Stale product data cannot overwrite a concurrent edit. If the product service definitively refuses a stale save before writing, the content run becomes Failed with a recorded reason and asks for fresh generation. If a commit acknowledgement is uncertain, the handoff remains pending and retains its exact request ID. It never silently starts a second product write.

Public queries select only explicitly visible page snapshots, with title, SEO fields, body and FAQs. Private queue records, source identities, actor names, internal counts and review notes are not part of that document. React renders all copy as text. An invalid or unpublished guide is not publicly readable.

## Exact retries and audit

Generation UUIDs are bound to the authenticated actor and normalized payload. UUIDs are canonicalized to lowercase. An exact retry returns the saved run; another actor or changed payload cannot reuse it. A saved `generating` or failed run does not automatically call the model again. AI mode permits at most five recorded requests per actor in ten minutes, makes one attempt without an automatic provider retry and has a twenty-five-second provider timeout. A failed result cannot establish whether a provider charged for an attempt.

Review commands carry their own request UUID, run UUID, expected revision and reason. Stored action receipts are checked before source freshness so a later source change cannot erase an already recorded result. Matching state changes and audit rows commit together. Concurrent exact product-handoff retries use the same product service receipt and finalize the content run once. Loss of a commit acknowledgement remains explicit until its saved state is checked.

History records generation start/completion/failure, layout choice, source fingerprint, missing fields, administrator review, product-draft handoff and public publish/unpublish. It is available per run with a stated one-hundred-event cap. Existing product publication history remains authoritative for whether a listing itself is live.

The interface preserves the exact pending mutation when a response cannot be verified. Checking saved status is read-only and keeps the recovery controls visible until the pending request is resolved. Wrong-target or incomplete receipts cannot be treated as successful saves. Opening a page, changing a view, refreshing or reading the backlog does not generate content or mutate records.

## Response and callback templates

Templates cover Confirmed, Unable, Follow Up and Awaiting Customer outcomes. They contain visible placeholders for the exact customer, record, outcome, missing evidence and agreed callback time. Staff review and send through the appropriate communications workflow; this studio does not send messages or place calls.

The primary number comes from `lib/site-policy.ts`. Optional `AUAPW_SUPPORT_PHONE` and `AUAPW_COMPANY_ADDRESS` add verified company contact details when configured. Blank settings remain absent. Phone numbers or addresses quoted from a reference website are not silently adopted as AUAPW’s own company details.

## Installation and access

Review the additive schema and apply it to the intended preview database after commerce, product-editor, CRM and CRM-sync storage are ready:

```sh
pnpm run migrate:crm-sync
pnpm run migrate:content-studio
```

The content migration creates `content_studio_runs`, `content_studio_events` and `content_studio_pages`. It generates no content, imports no customers and publishes nothing. Runtime handlers never run migrations.

`GET /api/admin/content-studio` accepts the queue, backlog, run and events views. `POST` accepts only the supported strict command schema, bounded to 4 KiB, with same-origin JSON and full current administrator authority. Responses are private and uncached. Every content transaction rechecks staff/owner credential versions using its own database client. Connections are released before calling a provider or the product service. Product mutations independently recheck live authority after their catalog lock; a credential/access revocation during a wait prevents the write.

Company-wide queue, backlog and publication controls are not exposed to Limited users. Department assistants retain their existing assigned-work and approved-knowledge boundaries. No new account, paid provider request, live migration or customer message is part of local verification.

## Validation limits

Behavioral tests exercise the actual service queries, transactions and state transitions with local SQLite fixtures and narrow PostgreSQL syntax adapters. They cover strict facts/layout schemas, existing draft preservation, source changes, durable receipt timing, provider failures, rollback and lost acknowledgement, concurrent handoff finalization, terminal stale failures, permission revocation, published-only visibility and test filtering. HTTP and UI tests cover authentication, origin/size checks, exact-target receipts and uncertain-request recovery. They do not establish a deployed PostgreSQL migration, real provider response, production throughput or email delivery.
