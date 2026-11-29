# Product details, private drafts and publication

The existing admin dashboard now opens individual products in a detail editor that follows the storefront's image-first layout. It supports titles, descriptions, an ordered gallery of up to eight public image URLs, price in USD, model/year, category, condition, availability, listed quantity and local Google feed exclusion.

## Routes and permissions

- Catalog editor: `/admin/products/[brand]/[slug]`.
- Inventory editor: `/admin/products/listing/[id]`.
- JSON API: `GET /api/admin/product-editor?kind=catalog&brand=...&slug=...` or `?kind=listing&id=...`; `POST` to the same endpoint.
- Both pages and the API require the existing owner session or an active individual staff account with a live `all` grant. Limited departmental accounts cannot use the product editor.
- Every mutation checks the current staff grant again under a database row lock and records the individual actor. Requests must originate from the same site, contain bounded JSON, and pass strict field validation.

Inventory titles and editor buttons open their exact listing ID. Catalog cards and manual-product rows open their exact brand/slug. The admin AI product search also returns the canonical editor link. A listing is never mapped to a storefront product by guessing from its title.

## Save, publish and unpublish

`save_draft` writes only a private draft and an audit event. It does not change the storefront source, catalog search, feed or checkout price. The editor shows a saved draft on reopening, while the published values remain available for comparison.

`publish` requires explicit UI confirmation. It writes the reviewed values to `manual_products` and `product_overrides` in one transaction. A linked inventory row is updated in that same transaction. The canonical overlay is shared by the storefront product page, brand listings, catalog search, feeds and authoritative order pricing. The first image is the primary image; the public product page renders the complete saved gallery. Existing catalog source provenance is preserved.

An inventory item requires an explicitly selected supported brand, a positive price and a stock quantity for its first publication. Its stable canonical slug is derived from its immutable listing ID. `product_publication_links` preserves the exact listing-to-catalog relationship. Seller ID, SKU and unrelated specifications remain unchanged. Once linked, the catalog and inventory editor operate on the same saved product and draft. Changing the brand of an existing canonical product is not supported by this editor.

Catalog products may have no listed price; they continue through the site's existing quote-only flow. An unspecified catalog quantity remains explicitly unknown. A saved quantity is an availability limit, not a reservation ledger or live warehouse integration. Checkout verifies the current catalog price, rejects unavailable or zero-stock products, and counts repeated cart lines against the saved quantity.

`unpublish` preserves the source record but sets an explicit unpublished state plus the existing hide/feed-exclusion markers. The record disappears from the public catalog, direct canonical detail lookup, legacy product resolution, feeds and checkout. Resetting a legacy override cannot accidentally republish it. Publishing that individual record again restores visibility after review.

The pre-existing replacement-upload policy remains in force for every untouched legacy row. Only explicitly published individual products bypass that reset filter; archived bundled products are not revived.

## Concurrency and audit

GET returns a version fingerprint of the current source, override, mapping and draft. POST requires that exact `expectedVersion` and a UUID `requestId`. Source imports, override changes, inventory changes or another draft/save invalidate stale versions. A stale action returns HTTP 409 and requires refresh/review.

A repeatable-read transaction serializes product-editor mutations, locks current source rows and writes the publication/draft plus `product_editor_events` together. Concurrent legacy writes that cause a serialization failure return a stale-version 409 instead of being overwritten. Audit failure rolls back the entire action. The event stores actor identity, intent, changed field names, before/after versions and the confirmed response. Reusing the same request ID with another actor or payload returns 409. After a lost acknowledgment, retrying the identical request returns the original result without repeating publication.

Cache invalidation runs only after the database commit. Publication and unpublication invalidate the exact public detail page, brand layout, search, feed and legacy routes. If an acknowledgment or cache step is interrupted, the UI preserves the exact request for a safe retry or reload.

## Images and product claims

The editor accepts public HTTPS image URLs or supported site asset paths. It does not upload files, scrape images, call an image provider or fetch arbitrary URLs on the server. Gallery images use the existing unoptimized browser image rendering. Generated/fallback imagery remains labeled illustrative, and product images are not described as verified photos. The detail page does not invent review scores or seller verification from the mere presence of a product image.

Publishing changes the site's catalog and local feed. It does not prove that Google has fetched, approved or displayed the item. Google fetch history remains the evidence for that external step.

## Reviewed setup

After reviewing the target database and applying the existing manual-products and merchant schema, run:

```sh
node scripts/migrate-product-editor.mjs
```

The migration adds gallery, availability, quantity, condition, publication state and publication time to `manual_products`, plus `product_publication_links`, `product_editor_drafts` and `product_editor_events`. Existing rows receive the `legacy` publication state and retain their previous visibility policy. The editor returns a specific storage-not-ready error when its migration is missing; it does not create schema during a request.

No remote migration, actual catalog publication, customer purchase or provider request is performed by the implementation tests. Local SQLite integration tests cover access control, draft isolation, shared public price/gallery propagation, stock checks, explicit publication and unpublication, listing mapping, stale/concurrent edits, idempotent retries, audit rollback, live staff revocation and HTTP boundaries.
