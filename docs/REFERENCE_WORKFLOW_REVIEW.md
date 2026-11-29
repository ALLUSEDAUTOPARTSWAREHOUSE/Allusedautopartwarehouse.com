# Reference workflow review

Reviewed on 28 November 2026 after the user supplied an older order workbook and corrected the reference website to `partscentral.us`.

## Scope and evidence limits

The workbook opened in Excel for the web without a sign-in requirement. The browser was switched to **Viewing**, that mode was verified, and the source remained unchanged. Excel reported 32 worksheets: 16 monthly sheets from August 2021 through November 2022, nine named operational sheets and seven generically named sheets. Review covered the header cells in the November 2022 order sheet and five auxiliary workflow sheets. An ordinary Download a Copy attempt did not complete, so no local workbook, full-row audit or calculated-value extraction was available.

The review did not read payment credential values, import customer records, execute formulas, calculate historical totals, verify duplicates across rows, or infer actual status distributions. A bounded follow-up inspected three formula-bar expressions in November 2022 row 2, without reporting their values. The sharing URL and customer/order data are deliberately absent from this repository document. The header names below are schema evidence only.

PartsCentral's **public** pages were inspected. The user subsequently supplied the actual admin entry, `https://partscentral.us/dashboard/login`. The browser verified an Employee ID/password form. A secure sign-in request was declined, so authentication stopped and no private dashboard was inspected. An authorized session or screenshots are still needed to compare that layout; public storefront structure and a login form are not proof of backend capabilities.

## Main order worksheet: observed headers

The reviewed range was `Nov2022!A1:AN1` (40 cells). C, O and AN were blank.

| Columns | Observed labels | Application meaning and current boundary |
| --- | --- | --- |
| A, B, D, E, L | Order No; CUSTOMER NAME; EMAIL ID; PHONE NUMBER; Part | The native CRM already indexes current commerce orders, customers and lead requests with exact source links. This is not an import of historical sheet records. |
| F–H | CARD NUMBER; EXP DATE; CVV | These must not become ordinary CRM columns or AI context. Payment workflows should retain processor references/status and permitted display metadata, with card entry handled by the payment provider. No credential values were inspected. |
| I–K | BILLING ADDRESS; SHIPPING ADDRESS; Residential / Commercial Unloading Eqp | The Order Desk now exposes the saved billing, delivery, address-type and liftgate fields from the canonical checkout record. Historical source labels still need a reviewed import mapping. |
| M, N, P, Q | YARD INFO; PO STATUS; Yard charge Amount; Yard charge Date | Implemented supplier/yard records, DNC restrictions, purchase orders and separately evidenced supplier charges/refunds with dates and reconciliation. |
| R–T | APPROVALCODE; Charged As On; INVOICE STATUS | Preserve separately from order status. The labels alone do not establish payment settlement, an approval-code format or the meaning/type of Charged As On. |
| U–Z | COST PRICE; OWN SHIPPINGONLY; Additional Shipping Cost; TOTAL BUY; SELLING PRICE; GP | Implemented a per-order immutable cost ledger and integer-cents gross-profit calculation using the sampled formulas below. Missing cost evidence is explicitly incomplete. Marketing expenses remain a separate business function. |
| AA–AF | Cx Refund/disputed Amount; Return shipment; Replacement Buy; Replacement Shipment; Yard Refund Amount; Final GP | Implemented distinct ledger categories, customer refund/dispute cases, partial settlements and supplier recoveries. An evidenced internal record is not a provider refund execution. |
| AG, AK, AM | Sale Made by; Sale Entry / Invoice Made by; Handling Agent Name | Preserve seller, entry/invoice author and current handler as distinct roles. Current individual logins/activity capture new actions; they do not reconstruct historical attribution. |
| AH, AL | Date of sale; Order Status | Preserve source sale date and source state separately from import time and later system events. Exact legacy status values remain unverified. |
| AI, AJ | Warranty; Miles Promised | Record the specific documented customer promise separately from general guidance and independently verified unit mileage. Current generic policy labels are not proof of a historical order's terms. |

## Auxiliary worksheets

| Sheet and reviewed range | Exact observed header sequence |
| --- | --- |
| PO Sent, A:F | Order Number; Name of the yard; Amount; Yard Charged Amount; Refund Received; Difference in amount |
| Customer service Follow up, A:B | Order No; Notes |
| CX Refunds, A:I | ORDER NUMBER; ORDER CHARGED DATE; REFUND REASON; REFUND PROMISED DATE; REFUNDABLE AMOUNT; REFUNDED AMOUNT; REFUNDED DATE; BALANCE TO BE REFUNDED; Status |
| Yard refunds, A:H | Order no; Yard Name; Refund date; Refund Amount; Refund Amount; Lost Amount; Refund Status; NOTES |
| DNC Yards, A:D | Yard Name; Yard name; Total Amount; Info |

Other visible tabs included monthly order sheets, Store Credit, Unresolves Problematic, litigation and cx service-. Their full schemas and records were not inspected. Two identical Refund Amount headers in Yard refunds, and the two near-identical yard-name headers in DNC Yards, make header-only automatic import ambiguous. Their business meanings need actual owner-reviewed mapping before any importer assigns them to canonical fields.

## Sampled financial formulas

The formula bar exposed these exact expressions in `Nov2022`, row 2:

| Cell | Exact formula | Meaning from the verified header references |
| --- | --- | --- |
| X2 — TOTAL BUY | `=SUM(U2)+(V2)+(W2)` | Cost price + own shipping + additional shipping cost |
| Z2 — GP | `=Y2-X2` | Selling price − total buy |
| AF2 — Final GP | `=SUM(Z2-(AA2+AB2+AC2+AD2-AE2))` | GP − customer refund/disputed amount − return shipment − replacement buy − replacement shipment + yard refund amount |

All three sampled cells contained formulas, so row 3 was not inspected. These are verified sample expressions, not evidence that every monthly sheet uses the same formulas, that every cost is entered consistently, or that the resulting profit reconciles to provider settlements. No financial values were reported.

## Relationship to the current PR

The separate PR now implements AUAPW's own spreadsheet-style Order Desk, supplier purchase-order reconciliation, customer refunds, supplier recoveries, disputes, support cases, store credit, DNC supplier enforcement and recorded-cost gross-profit reporting. Every operational record links to a canonical source order. The index exposes 41 admin columns, horizontal scrolling with frozen references, filters and formula-safe current-page CSV. Limited staff receive only permitted columns and assigned records. See [ORDER_OPERATIONS.md](./ORDER_OPERATIONS.md).

The reviewed formulas are implemented for newly recorded evidence. Historical gross profit and all 32 workbook sheets are not claimed to be verified or imported. Raw card numbers, expiry dates and CVV values are excluded from the CRM and AI context. The directory includes five department roles, Limited/All access and secure email invitations with separately recorded setup and delivery states.

A faithful migration should use one canonical order identity with separate customer, supplier, purchase, shipment, payment-reference and service-case records. Monthly sheets become dated views; refunds, replacements and supplier recoveries remain distinct events linked to the order. Original source sheet/row identifiers and reviewed status mappings are needed to avoid double-counting records repeated in several tabs. Import must start as a preview with validation and a rejected-row report, not silently turn source notes into confirmed payments or new customer messages.

## Public reference site observations

- The [PartsCentral homepage](https://partscentral.us/) exposes vehicle/make navigation and engine/transmission categories, with links to tracking, support tickets, payment lookup and FAQs.
- A [sample product page](https://partscentral.us/product/2013-dodge-avenger-engine-2-4l-vin-b-8th-digit-engine-id-ed3-federal-4-speed-transmission-79000) visibly presents a specification selector, price, recorded availability/condition, cart actions and description/warranty/shipping/payment sections. Reference-image labeling is visible. Search snapshots also contain detailed variants, but those cached values were not treated as current stock or fitment evidence.
- [Track order](https://partscentral.us/account/track-order) asks for an order number and email or phone. [Submit a ticket](https://partscentral.us/account/submit-ticket) asks for name, order ID, email, phone and message. [Payment lookup](https://partscentral.us/account/payment-details) asks for a reference number. No form was submitted and no customer order or payment was accessed.
- The [FAQ](https://partscentral.us/account/faq) covers sourcing, fitment, quality, warranty, shipping, tracking, payment, quotes and support. These are that site's published claims; they were not adopted as AUAPW commercial promises.

## Concrete AUAPW corrections prompted by the review

The review found an active VIN form backed by random vehicle data and a separate unused checkout endpoint backed by simulated pricing. Both are corrected in the follow-up change: the VIN form uses bounded NHTSA decoding with explicit unavailable/partial states, and the obsolete checkout endpoint returns 410 without calling payment services. See [VIN_DECODING.md](./VIN_DECODING.md) and [CHECKOUT_ENDPOINT_RETIREMENT.md](./CHECKOUT_ENDPOINT_RETIREMENT.md).

Product FAQ and shipping-help copy also contained conflicting or unsupported mileage, delivery, return and remedy claims. The targeted guidance correction uses consistent shared labels where supported and directs conflicting details to exact-order verification and the existing policy pages. It does not silently create a new commercial policy or alter checkout prices. Differences between existing policy sources remain a business-review item.
