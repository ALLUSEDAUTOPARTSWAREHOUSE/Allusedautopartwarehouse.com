import type { KnowledgeStarter } from '@/lib/knowledge-policy'

const audience: KnowledgeStarter['audience'] = ['sales_agent', 'support_team', 'buying_team', 'finance_team', 'developer_team']
const sourceLabel = 'AUAPW operational guidance; verify product specifications and written store policies before promising an outcome.'
const article = (item: Omit<KnowledgeStarter, 'audience' | 'sourceLabel'>): KnowledgeStarter => ({ ...item, audience: [...audience], sourceLabel })

/** Searchable first-party playbooks, not assertions about an individual part.
 * No live stock, mileage, diagnosis, warranty entitlement or customer history is
 * invented here. Published administrator articles can supply reviewed specifics.
 */
export const KNOWLEDGE_STARTERS: KnowledgeStarter[] = [
  article({
    id: 'builtin-intake-and-evidence', title: 'New parts enquiry: collect the right information', category: 'fitment', partType: 'general',
    summary: 'A consistent intake checklist for a customer, mechanic or repair shop seeking a replacement part.',
    content: `Start with the customer's requested part and their vehicle year, make, model, VIN when available, and the problem they are trying to solve. Ask whether a mechanic has identified the failed component. Record an exact part number, engine or transmission code, label photograph, and relevant configuration details when available. Keep customer statements separate from independently checked information.

Find the exact catalog product before discussing its price, stock, condition or included components. Record the product reference and the time of the lookup. A similar title, vehicle name or image is not a fitment confirmation. If evidence conflicts, keep the enquiry open and request review rather than guessing.

Close the intake with a clear next step: who will confirm compatibility, what information is missing, and when the next update will be attempted. Do not invent a delivery deadline, diagnostic result or supplier commitment.`,
  }),
  article({
    id: 'builtin-brand-catalog-workflow', title: 'Browse by brand and open the exact product', category: 'general', partType: 'general',
    summary: 'Use the portal catalog and product record as the common reference for sales, support and content.',
    content: `Choose the vehicle brand in the portal catalog, then search the available engine, transmission or other part records by model, year, part number or product title. Open the exact product inside the portal. If several results look similar, show the differences that are actually recorded and ask for the missing vehicle details.

Use the saved product price and availability, with their source and checked time. Quote-only pricing is unknown until a real quote is recorded. An unavailable catalog or failed connection does not mean zero stock. An illustrative image must not be described as a photograph of the actual shipped unit.

Administrators can edit the product's draft and review the publication change. A private draft does not change the live product. A sales or support suggestion does not grant publishing permission. Preserve the exact record link in the CRM conversation so the next user can continue from the same evidence.`,
  }),
  article({
    id: 'builtin-engine-fitment', title: 'Engine enquiry: verify the vehicle and engine variant', category: 'engines', partType: 'engine',
    summary: 'Questions to resolve an engine match without guessing interchange compatibility.',
    content: `Collect the vehicle identity, VIN when available, engine code or label, displacement if documented, fuel type, aspiration and the customer's existing part number. Ask the installer to identify relevant build-date, emissions, drivetrain, electronics or accessory differences using the vehicle manufacturer's service and parts information.

Compare those details with the exact offered engine record and supplier documentation. Ask who performed the interchange check and retain the written evidence. Vehicle year, make and model alone should not be presented as a guarantee that every engine variant will interchange.

Draft response: “I can review this engine against the vehicle details and the exact engine/part code. Please send the label or part number your mechanic has confirmed. I will identify any missing compatibility information before treating the match as confirmed.” Do not replace the bracketed review with an invented approval or claim that a VIN decoder verifies the offered used engine.`,
  }),
  article({
    id: 'builtin-engine-inclusions', title: 'Engine assemblies: explain exactly what is included', category: 'engines', partType: 'engine',
    summary: 'Avoid assumptions about accessories, sensors and other components included with an engine.',
    content: `Ask the supplier or inventory owner for the exact included-components list for the offered unit. Record whether the description refers to an engine assembly, long block, short block or another configuration, using the supplier's own documented terminology. Do not assume that any named assembly includes every accessory shown in a reference photo.

Clarify recorded inclusions and exclusions for manifolds, wiring, control modules, sensors, turbocharger/supercharger equipment, fuel components and mounting hardware only where they are relevant to this enquiry. These are questions, not a standard promise that those items are supplied or reusable.

Give the customer and mechanic the same written list before a purchase decision. If an item is not documented, label it “inclusion not confirmed.” Never promise that existing components can be transferred without the installer verifying the required procedure and compatibility.`,
  }),
  article({
    id: 'builtin-condition-mileage-history', title: 'Condition, mileage and testing history', category: 'part_history', partType: 'general',
    summary: 'Distinguish recorded history, supplier statements, inspected evidence and unknown facts.',
    content: `Report mileage, donor details, test results and condition only when the exact product or supplier record contains them. State the source and date. “Supplier reported” and “independently inspected” are different evidence levels. Do not infer low mileage from appearance, vehicle year, an attractive image or a sales target.

Ask for the actual unit's photos and any available testing record. Describe what the document says without extending a limited check into a guarantee of remaining service life. Record missing serial/part identifiers, unknown mileage and unknown testing history explicitly.

For “How long will it last?” explain that the available record cannot establish a specific future lifespan. Discuss the written condition description, documented tests and the applicable written warranty instead. Do not invent “like new,” “fully rebuilt,” “OEM certified” or “tested perfect” claims.`,
  }),
  article({
    id: 'builtin-engine-diagnostic-intake', title: 'Engine symptoms: prepare a mechanic handoff', category: 'workshop_guidance', partType: 'engine',
    summary: 'Collect useful diagnostic evidence while leaving diagnosis and repair specifications to a qualified mechanic.',
    content: `Record the reported symptom in the customer's own words, when it occurs, whether the vehicle is currently in service, and any recent repairs. Ask for the mechanic's written diagnosis, diagnostic trouble codes as recorded, inspection findings and relevant test results if they exist. Do not convert a fault code or symptom alone into a confirmed engine-replacement recommendation.

Ask whether the mechanic has identified the underlying cause and what must be resolved before a replacement unit is installed. Request the vehicle-specific service procedure and required checks from the installer. Do not supply invented compression values, torque settings, fluid specifications, timing procedures or bypass instructions.

If the customer reports an immediate safety concern, advise them to avoid using the vehicle until a qualified professional assesses it. Keep the parts recommendation conditional on the actual diagnosis and confirmed fitment.`,
  }),
  article({
    id: 'builtin-transmission-fitment', title: 'Transmission enquiry: confirm the exact variant', category: 'transmissions', partType: 'transmission',
    summary: 'A structured check for transmission identity, vehicle configuration and documented interchange.',
    content: `Collect the vehicle details and VIN when available, the transmission code/label or part number, and the configuration documented by the installer. Ask whether the vehicle uses an automatic, manual, continuously variable or another transmission type; do not infer the exact unit from the model name alone.

Ask the mechanic or supplier to verify relevant engine, drivetrain, build-date, connector, control-module and programming differences against the exact proposed product. Retain the written interchange evidence and who confirmed it. If the offered record omits a required code, mark the match as unconfirmed.

Draft response: “Please share the transmission label or the part/code your mechanic identified. I can compare that with this exact unit's recorded details and flag anything still needing verification.” Do not promise plug-and-play operation or programming compatibility without documented confirmation.`,
  }),
  article({
    id: 'builtin-transmission-inclusions', title: 'Transmission package, controls and related components', category: 'transmissions', partType: 'transmission',
    summary: 'Resolve included parts and installer responsibilities before preparing an offer.',
    content: `Obtain a written list of the parts included with the exact transmission offer. Where relevant, ask about the torque converter, control electronics, transfer-case relationship, shifter components, mounts, sensors and associated hardware. An item appearing in a stock image is not evidence that it is included.

Ask the installer to identify any vehicle-specific programming, adaptation, cooling-system, contamination, fluid or setup work required by the applicable manufacturer procedure. Present these as review questions; do not prescribe a universal fluid, reset process or installation sequence.

Separate the price of the listed part from any independently quoted labor, programming, freight, deposits or additional components. If a charge or responsibility is not documented, request a written clarification before the customer approves the offer.`,
  }),
  article({
    id: 'builtin-transmission-diagnostic-intake', title: 'Transmission symptoms and escalation questions', category: 'workshop_guidance', partType: 'transmission',
    summary: 'Prepare evidence for the mechanic without diagnosing from a chat description.',
    content: `Record the customer's description of shifting, engagement, noise, leaks or warning messages, the conditions under which the concern appears, and whether a workshop has inspected the vehicle. Collect the exact recorded diagnostic codes and written findings if available.

Ask the mechanic to confirm the failed component and the proposed remedy using appropriate vehicle-specific diagnostics. Do not assume every shifting concern requires a replacement transmission or that replacing a control unit will resolve it. Never advise a customer to bypass a protective system or continue a risky road test to complete a sale.

The sales/support role is to coordinate the correct documented part and preserve the evidence. The mechanic remains responsible for diagnosis, safe testing and the applicable repair procedure.`,
  }),
  article({
    id: 'builtin-vin-and-fitment-evidence', title: 'VIN decoding and fitment evidence are separate checks', category: 'fitment', partType: 'general',
    summary: 'Use vehicle identity as an input to a documented product compatibility review.',
    content: `NHTSA's public VIN decoder provides information encoded in a vehicle's VIN. It is a vehicle-identification resource, not evidence that a particular used part, configuration, connector or software version will fit. Record the decoded result and its source when it is relevant to the enquiry, and keep missing fields unknown.

Confirm the offered product against the vehicle-specific parts/service information and the actual part identifier. Ask the mechanic or supplier to document the compatibility decision. A decoded vehicle identity and a catalog title should not be converted into an unconditional fitment guarantee.

Reference for vehicle identification: https://www.nhtsa.gov/vin-decoder . This portal does not claim to have performed a VIN lookup unless an actual connected tool or supplied record provides the result.`,
  }),
  article({
    id: 'builtin-workshop-handoff', title: 'Pre-installation handoff to a mechanic', category: 'workshop_guidance', partType: 'general',
    summary: 'Give the installer a clear record of the part, known facts and unresolved questions.',
    content: `Prepare a handoff containing the exact product reference, customer vehicle details, confirmed part/code, condition and mileage evidence when recorded, the included-components list, supplier test documents, and the applicable written order/warranty terms. Clearly separate confirmed facts from unanswered questions.

Ask the installer to verify the delivered unit's identifier and condition against the order before proceeding. The installer should use the applicable manufacturer service information for safe installation, specifications, programming and commissioning checks. This knowledge library is not a replacement for a workshop manual.

Record the installer's questions and the person responsible for answering them. Avoid promising labor coverage, compatibility, a deadline or a successful repair when the written source does not establish it.`,
  }),
  article({
    id: 'builtin-after-installation-concern', title: 'A problem after installation: capture evidence and escalate', category: 'customer_support', partType: 'general',
    summary: 'A neutral, useful support workflow for a reported part or installation issue.',
    content: `Acknowledge the reported concern and identify the exact order and installed product. Record when the issue appeared, the customer's description, the installer's findings, relevant diagnostic records and any supplied photos or documents. Do not decide from a chat message whether the part, installation or another vehicle system caused the issue.

Review the applicable written warranty/return terms and route the case to the authorized reviewer. Request only evidence relevant to the case. Preserve the original chronology and distinguish a staff-reported outcome from an approved remedy or a completed refund.

Draft response: “I have recorded the issue against your order. Please share the installer's findings and the relevant part identification so our support reviewer can assess the next step under the written terms.” Do not promise an outcome or instruct the customer to perform an unsafe test.`,
  }),
  article({
    id: 'builtin-price-stock-faq', title: 'FAQ: price, availability and quote-only products', category: 'policies', partType: 'general',
    summary: 'Answer price and stock questions from the current product and recorded quote.',
    content: `Use the exact published product record for its current displayed price and availability. If a price is absent, describe the part as requiring a quote; do not substitute a guessed price or zero. If inventory is out of stock, on backorder, unavailable or not independently verified, preserve that distinction.

Clarify which amount is the item price and which additional charges are actually recorded for the quote or order. Do not invent a discount, core deposit, tax amount, freight rate or installation cost. A new supplier or account balance must not be inferred from an internal investment entry.

Draft response: “The current record for [exact part] shows [verified price/quote-only state] and [recorded availability], checked [time]. I will confirm any missing charges and fitment information before giving you a final offer.” Fill placeholders only with verified values.`,
  }),
  article({
    id: 'builtin-warranty-faq', title: 'FAQ: explain the applicable written warranty', category: 'policies', partType: 'general',
    summary: 'Use the order and approved policy instead of inventing universal warranty terms.',
    content: `Find the written warranty associated with the exact product and order, together with the current approved policy and any recorded exceptions. Report the actual covered item, period, start condition, claim steps, exclusions and labor/shipping responsibilities only when the document specifies them.

Do not promise a standard number of days, automatic eligibility, full labor reimbursement or a guaranteed refund merely because another product has that term. If the policy source is unavailable or conflicts with the order, escalate the discrepancy before assuring the customer.

Draft response: “I can walk through the written warranty for this exact order and identify the information needed for a review. I will confirm any unclear coverage with the authorized team rather than promise a result before assessment.”`,
  }),
  article({
    id: 'builtin-shipping-tracking-faq', title: 'FAQ: shipping updates and customer tracking', category: 'shipping_orders', partType: 'general',
    summary: 'Explain saved shipment updates without inferring carrier scans or a delivery promise.',
    content: `Look up the customer's exact assigned order and its recorded shipment history. Report the carrier, tracking number, saved status and timestamp that are actually present. A manually entered update is staff-reported evidence. It is not an independently verified carrier scan.

If no tracking number is saved, say that it is not yet recorded; do not conclude that the parcel has or has not shipped. For an estimated arrival, use a current documented carrier/supplier estimate and label it as an estimate. Never generate a new delivery date to reassure the customer.

When shipment Auto mode is configured and enabled, a new saved update can create a customer email and appear in the customer's own timeline. An accepted email means the provider acknowledged it, not that the customer read it. Check the exact outbox status before claiming notification success.`,
  }),
  article({
    id: 'builtin-delivery-damage', title: 'Delivery concern or visible damage', category: 'shipping_orders', partType: 'general',
    summary: 'Collect the delivery facts and route a concern without making a premature liability decision.',
    content: `Identify the order, delivered product, recorded tracking reference and the time the concern was noticed. Ask for relevant photos of the packaging, label and product, together with the customer's description and any delivery record they have. Request no more personal information than the case needs.

Preserve the evidence and route the case through the approved support process. Consult the written carrier, supplier and store instructions before advising on inspection, return authorization or disposal. Do not invent a claim deadline, tell the customer that liability is established, or promise reimbursement before an authorized decision.

Keep the customer informed about the next review step and the responsible team. Record each actual update with its timestamp; a planned follow-up is not a completed resolution.`,
  }),
  article({
    id: 'builtin-return-dispute-review', title: 'Returns, cancellations and disputes: build the evidence', category: 'returns_disputes', partType: 'general',
    summary: 'Create a factual case chronology and preserve the approval boundary for remedies.',
    content: `Start with the exact order, product, customer request and applicable written terms. Build a chronology from recorded order changes, shipment entries, communications and supplied documents. Mark who reported each fact and when. A reported “confirmed” workflow outcome does not establish payment, delivery or a completed refund.

List missing evidence and the available authorized review path. Do not infer a payment-provider dispute decision, assign legal liability, create a return authorization or approve money movement through an AI draft.

Draft response: “I understand the requested resolution. I have attached the recorded timeline and the documents you provided for review under the applicable terms. I will update you when the authorized team records its decision.” Replace that sentence if the records have not actually been attached or a review has not been created.`,
  }),
  article({
    id: 'builtin-price-objection', title: 'Sales objection: “The price is too high”', category: 'sales_objections', partType: 'general',
    summary: 'A respectful price discussion grounded in comparable, documented offers.',
    content: `Ask which total or alternative the customer is comparing and what matters most: verified fitment, documented condition, included components, timing or written coverage. Compare only facts available for the exact offers. Do not make up competitor pricing or claim a higher price guarantees better quality.

Draft: “I understand the price matters. We can compare the exact part/code, recorded condition, included items, freight and written warranty so you can assess the complete offer. Which of those is most important for your repair?”

If an approved alternative or discount exists, describe its actual terms. Otherwise offer to request a review or another sourced option. Do not invent scarcity, pressure the buyer with a false deadline, or offer an unapproved reduction.`,
  }),
  article({
    id: 'builtin-used-rebuilt-comparison', title: 'Sales objection: used, rebuilt or remanufactured?', category: 'sales_objections', partType: 'general',
    summary: 'Compare recorded product descriptions without inflating a part’s condition category.',
    content: `Use the exact condition description supplied for each offered unit. Ask what work, testing or inspection is documented and what the written coverage says. Do not relabel a used part as rebuilt or remanufactured to reassure a buyer, and do not assume those terms establish identical processes across suppliers.

Draft: “Let us compare the actual records for the options: identification, condition description, documented work or tests, included parts and written coverage. I will keep anything the supplier has not confirmed clearly marked.”

If a buyer needs a particular standard or certification, request that exact evidence from the supplier. An image, a category label or an AI explanation does not substitute for the document.`,
  }),
  article({
    id: 'builtin-trust-objection', title: 'Sales objection: confidence in an online parts purchase', category: 'sales_objections', partType: 'general',
    summary: 'Build confidence through verifiable records and transparent next steps.',
    content: `Offer the exact product identifier, actual available photos, recorded condition, written terms and the store's published contact/support route. Explain the order and tracking steps that are truly implemented. Do not invent customer testimonials, supplier counts, certifications, payment guarantees or reputation scores.

Draft: “You should be able to review the part and the written offer clearly. I can show the exact product details, identify what is still unconfirmed, and explain the recorded order/support process before you decide.”

Customer payment credentials belong only in the approved secure checkout. Do not request card numbers, passwords, one-time codes or API credentials in a chat to complete a sale.`,
  }),
  article({
    id: 'builtin-delay-rebuttal', title: 'Reply to a delay concern without inventing an ETA', category: 'customer_support', partType: 'general',
    summary: 'Acknowledge the impact, report the latest evidence and give an honest next step.',
    content: `Read the exact order and shipment record first. State the most recent recorded update and its timestamp, together with what is still unknown. An old update is not evidence that nothing has happened since then, and an unrecorded carrier scan must not be invented.

Draft: “I understand the delay affects your repair. The latest update currently recorded is [verified update] at [recorded time]. [Specific detail] is not yet confirmed. The next step is [actual assigned follow-up].” Do not say that a carrier was contacted or a case escalated unless that action is recorded.

Use a real follow-up task when a person must check the next step. Keep the task owner and due time visible in the CRM rather than relying on an unsupported conversational promise.`,
  }),
  article({
    id: 'builtin-history-handoff', title: 'Customer history and a clean team handoff', category: 'part_history', partType: 'general',
    summary: 'Use exact linked records, permission-scoped history and clear outcomes.',
    content: `Open the customer's contact and the exact related order, lead or assigned chat. Summarize the requested part, known vehicle details, recorded quote/order status, important dated communications, pending questions and the next responsible person. Link the source record rather than copying private tokens or unrelated customer data.

Limited staff see only records their live permissions and assignments permit. A missing assigned record does not prove that no customer history exists elsewhere. Avoid joining people by a similar name alone; review exact contact identifiers before treating records as the same customer.

Separate “opened,” “follow-up planned,” “customer reported confirmed,” and an actual saved source status. Include timestamps and leave unknown outcomes unknown. Keep complaint notes factual and relevant to the case.`,
  }),
  article({
    id: 'builtin-supplier-sourcing', title: 'Buying and sourcing: request a reviewable offer', category: 'sourcing', partType: 'general',
    summary: 'A supplier evidence checklist that supports a clear, auditable purchase decision.',
    content: `Prepare the exact vehicle/part requirement and unresolved fitment questions. Request a supplier offer identifying the unit, condition, recorded mileage or test evidence, actual photos, included components, availability-check time, price, freight, deposits and written coverage where applicable.

Compare offers on the same documented scope. A catalog retail price is not a supplier purchase quote, and a previously saved listing does not establish present supplier stock. Mark missing terms and ask the responsible buyer to resolve them.

The assistant may prepare a comparison and questions. It must not claim to place a purchase order, transfer funds, contact a supplier or approve an unrecorded purchase. Use the organization's authorized buying process for the actual commitment.`,
  }),
  article({
    id: 'builtin-product-content', title: 'Product-page content and FAQ writing checklist', category: 'general', partType: 'general',
    summary: 'Create useful engine, transmission and parts copy from verified product fields.',
    content: `Use the actual product title, brand, identifiers, documented vehicle range, condition, images, price state and stock state. Explain the recorded included-components list and the review needed for fitment. If mileage, test results, certification, compatibility or warranty details are absent, ask for them or state that they are not confirmed.

Useful FAQ topics are: Which exact part is this? What is included? What vehicle details are needed to confirm fitment? Is the price a confirmed item price or quote-only? What is the recorded availability? Where can the customer see order and tracking updates? Which written terms apply? Answer each from a recorded source rather than a generic sales claim.

Save copy as a private draft, review the full product layout and publish the exact approved version. Search-friendly wording must not introduce unsupported make/model coverage, performance claims, reviews or keyword-stuffed facts.`,
  }),
  article({
    id: 'builtin-support-chat-tone', title: 'Chat openings, clarification and respectful rebuttals', category: 'customer_support', partType: 'general',
    summary: 'Draft helpful replies that resolve the real question without pressure or fabricated actions.',
    content: `Acknowledge the question, ask one or two useful missing details, and provide the next evidence-based step. Match the customer's language and familiarity with vehicle terms. Explain a necessary technical term in plain language. Treat objections as questions to resolve, not a reason to pressure the customer.

Opening draft: “I can help with the part enquiry. What vehicle and part are you working on, and has a mechanic confirmed a part/code?” For an existing order, ask for the order reference and use the assigned record before reporting status.

Keep suggested replies clearly marked as drafts until the staff member sends them through the actual chat control. Do not say “I checked,” “I refunded,” “I called,” or “I escalated” unless the relevant action really occurred. Do not disclose another customer's information or request payment secrets.`,
  }),
  article({
    id: 'builtin-reputation-recovery', title: 'Service recovery and customer reputation', category: 'customer_support', partType: 'general',
    summary: 'Respond to a dissatisfied customer with a factual record and an authorized next step.',
    content: `Acknowledge the reported experience without making an unsupported liability decision. Review the exact record, identify the concrete unresolved issue, and offer the next step that is actually authorized. Keep private order, contact and payment details out of public-facing drafts.

Do not fabricate reviews, imply that an external rating was checked when no review feed is connected, or promise a refund in exchange for a positive review. Keep any invitation to give feedback consistent with the approved store process.

Record the promised follow-up as real assigned work when the workflow supports it. Later report the actual recorded outcome, including an unresolved or unable-to-proceed state, instead of inventing a successful resolution.`,
  }),
  article({
    id: 'builtin-safety-and-unknown-specifications', title: 'Safety, recalls and vehicle-specific specifications', category: 'workshop_guidance', partType: 'general',
    summary: 'Know when a parts conversation needs authoritative information or professional assessment.',
    content: `When a question involves safety-critical systems, hazardous work, an active warning or a potentially unsafe vehicle, keep the sales discussion separate from a repair diagnosis. Ask a qualified professional to assess the specific vehicle and use the applicable manufacturer procedure. Do not invent torque values, fluid types, wiring changes, programming steps or safety-system bypasses.

For a recall question, direct the reviewer to the relevant official manufacturer or NHTSA recall information and record the exact search result and date when available. This library has not performed a live recall lookup and cannot clear a vehicle or part as recall-free.

An accurate answer may be a list of the missing identifiers and the correct verification step. Do not fill a knowledge gap with a confident compatibility or safety promise.`,
  }),
]
