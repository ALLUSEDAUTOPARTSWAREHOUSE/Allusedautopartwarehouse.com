# Internal knowledge and published product catalog

The existing administrator and staff portals now contain searchable parts guidance and an internal view of the current published catalog. Sales and support can open the exact article or product without leaving their portal. These reads do not grant product-publishing or administrator permissions.

## Routes and service contracts

| Surface | Route | Access |
| --- | --- | --- |
| Published guidance | `/admin/knowledge?articleId=...` or `/staff/knowledge?articleId=...` | Signed-in employees; selected department audience applies to limited accounts |
| Managed article editor | `/admin/knowledge?edit=...` | Owner or active individual all-access staff |
| Staff brand catalog | `/staff/catalog?brand=...&q=...` | Signed-in employees; published products only |
| Staff product detail | `/staff/catalog/[brand]/[slug]` | Signed-in employees; the exact published product |
| Published knowledge API | `GET /api/knowledge` or `?id=...` | Published, permitted article data only |
| Managed knowledge API | `GET/POST /api/admin/knowledge` | Full administrator access; POST requires same-origin JSON |
| Internal catalog API | `GET /api/portal/catalog` or `?brand=...&slug=...` | Current published product data only |

`lib/knowledge.ts` exports `searchKnowledge(input)` and `getKnowledgeArticle(id)` for the embedded AI's read-only retrieval, plus the separate administrator list/document/mutation methods. `lib/portal-catalog.ts` exports `portalCatalogIndex(input)` and `portalCatalogProduct(brand, slug)`. Client-safe shapes and strict query schemas are in `knowledge-policy.ts` and `portal-catalog-policy.ts`.

Knowledge searches support literal text, category, engine/transmission/general type, brand and pages of 20. Brand-neutral guidance is available under each selected brand. Built-in articles precede matching managed articles; the combined list paginates without duplicating entries. The source URL remains inside the caller's portal. A retrieval timestamp describes when the tool checked the source, not a new publication or external verification.

## Guidance and evidence

`lib/knowledge-starters.ts` contains source-controlled operational guidance. It asks the team to collect VIN/engine/transmission/part identifiers, verify the exact offered unit, document supplier evidence and route diagnosis or repair questions to a qualified mechanic. These articles are labeled guidance. They do not assert live stock, exact interchange compatibility, mileage, a warranty entitlement, a diagnosis, a repair specification or a delivery promise.

Built-in content is immutable through the API. An administrator can copy it into a new managed draft for review. Built-in publication dates are unknown and returned as null; the application does not invent historical timestamps.

Managed articles identify their source in `sourceLabel` and choose which existing departments may read them. Saved content is reference data for search and AI retrieval. It must never be promoted into system instructions or used to override the assistant's access checks, approval rules or evidence requirements. The library does not ingest arbitrary URLs, scrape websites, import private credentials, make provider calls or execute article content.

## Private drafts and publishing

The knowledge table keeps `draft_values` separate from `published_values`. Creating or saving a draft never changes what staff search or AI retrieval can read. Publishing replaces the reviewed public revision and clears the draft. Unpublishing preserves the administrative record and audit history but removes the article from staff search and retrieval immediately. Reading a published article does not expose its private draft even when the caller has administrator access; the editor uses a separate endpoint.

All-access staff remain individually identified in audit records by live name, email, staff ID and department. Limited users cannot list private drafts or call publication mutations. Department audience filtering and publication status are applied in SQL before pagination; hidden records cannot displace permitted results. Staff authentication is checked against current account status, role and credential session version. Administrator writes recheck and lock the staff and credential rows before changing knowledge.

Every mutation requires a UUID request ID. Editing an existing article also requires its exact version. Concurrent or stale changes return HTTP 409 for refresh and review. The draft/publication update and audit event commit together; audit failure rolls the operation back. An identical request can be retried after a lost acknowledgment without creating a second article or publication. A reused request ID with different content or identity is rejected.

## Internal catalog data

The staff catalog uses actual published database records and current overrides, including title, description, price, availability, quantity, condition, model/year and image gallery. Brand counts use published rows rather than old bundled manifest counts. Private drafts, unpublished records, archived pre-reset products, override notes, seller identities and customer records are not included.

The exact internal product page uses the same live manual-product/override read used by checkout. A missing price is quote-only; an unspecified quantity stays unknown. This is saved catalog availability, not a warehouse reservation or a carrier/supplier confirmation. Illustrative images remain identified as illustrations. Reads cannot change price, stock, publication or provider settings.

## Storage and failures

After reviewing the target database, apply:

```sh
node scripts/migrate-knowledge.mjs
```

The migration creates `knowledge_articles` and append-only `knowledge_events` storage. It does not seed, publish or change any live article. The starter guidance comes from reviewed application source.

When managed knowledge tables are absent, published search can return authorized built-in guidance with `storageReady:false`; the UI states that managed storage is unavailable and disables managed creation until setup is ready. Other database failures are reported as unavailable, never as a confirmed empty library or zero stock. API responses are private and not cached.

Local SQLite integration tests cover real scope predicates, private/public separation, department filtering before pagination, built-in/managed pagination, literal SQL-safe search, stale edits, UUID retries, audit rollback, lost acknowledgments, current staff revocation, request size/origin boundaries, published catalog visibility, current price/stock reads and safe unavailable states. Tests do not mutate a remote database, create real users, call a model or send customer communications.
