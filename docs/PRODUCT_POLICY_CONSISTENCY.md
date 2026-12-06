# Product-help policy consistency

## Scope

`ProductFAQ` and `ShippingInfo` now read consistent shipping-price, return-window,
warranty-summary and telephone labels from `lib/site-policy.ts` through the
client-safe `lib/product-policy-guidance.ts`. Policy links remain on AUAPW.

The product-help components no longer make independent promises about delivery
days, insurance amounts, replacement deadlines, refund speed, tracking-email
deadlines, support hours, mileage ranges, remaining service life or universal
inspection procedures. They link the written policies and ask the parts team
to confirm the exact unit and current order terms.

This change does not modify product prices, shipping calculations, quote-only
reservation charges, checkout, invoices, legal policy pages or the constants in
`lib/site-policy.ts`. It does not adopt a competitor's policies or guarantees.

## Consistent summaries

- Fixed-price checkout shipping uses `SHIPPING.price` and `SHIPPING.label`.
  Quote-only reservations have a separate delivery selection; product help
  does not calculate those charges.
- `RETURNS.window` supplies the current 30-day return-window summary, consistent
  with the return-policy page's stated window. Eligibility remains conditional.
- `WARRANTY_SUMMARY` supplies the existing 90-day used/rebuilt-parts summary.
  The help links the applicable written coverage, exclusions and claim steps;
  it does not expand the summary to every item or remedy.
- Telephone display and link use the existing shared telephone constants.

## Source-policy conflicts still requiring review

These differences require the business's actual approved terms. This patch does
**not** claim that those approvals or the conflicting source text are resolved.

| Subject | Current source differences | Product-help behavior |
| --- | --- | --- |
| Transit timing | `site-policy.ts` describes 3–7 business days after a 1–2-day dispatch estimate. `shipping-policy/page.tsx` and `terms/page.tsx` describe 7–14-day shipping/delivery windows. | No independent numeric delivery promise; request the current written order estimate. |
| Insurance and damage remedies | `site-policy.ts` describes insured shipments and a replacement/refund process. `shipping-policy/page.tsx` disclaims carrier-negligence liability and recommends additional insurance. | Confirm coverage and claim instructions for the exact order; no insurance amount or replacement deadline. |
| Core requirements | The shared summary says no core charge on used parts; the old engine FAQ claimed core charges generally. The conditions for other units are not established by the product-help contract. | Request the unit's written core requirement and applicable exceptions; do not introduce a fee or blanket exemption. |
| Tracking communications | Existing invoice and checkout terms describe tracking-email timing; actual shipment updates and email-provider results are separate operational records. | Use recorded shipment details and the carrier when available; no delivery or email-receipt guarantee. |

Reviewing the authoritative commercial terms should include policy pages,
shared constants, checkout terms, invoices, feed metadata, AI policy content and
customer guidance so their final statements agree.

## Verification

`scripts/product-policy-guidance.test.cjs` checks actual FAQ/shipping rendering,
shared-label derivation, policy links, accordion behavior and removal of the
conflicting promise patterns. Tests do not send messages or modify orders.
