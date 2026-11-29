// Generated from lib/knowledge-starters.ts. Do not hand-edit or add customer data.
export const KNOWLEDGE_SOURCE_SHA256 = "a9967d78842b3507c80b80c02cfc7c581b28f7cf35fe0d3d201e8da936f5971f";
export const KNOWLEDGE_CATEGORIES = {
  "fitment": "Fitment verification",
  "engines": "Engines",
  "transmissions": "Transmissions",
  "sourcing": "Buying and sourcing",
  "sales_objections": "Sales objections",
  "customer_support": "Customer support",
  "shipping_orders": "Shipping and orders",
  "returns_disputes": "Returns and disputes",
  "payments_quotes": "Payments and quotes",
  "policies": "Approved policies",
  "workshop_guidance": "Workshop questions",
  "part_history": "Part history",
  "customer_history": "Customer and team history",
  "parts_catalog": "Other parts and assemblies",
  "marketing_content": "Content and reputation",
  "general": "General guidance"
};
export const KNOWLEDGE_ROLES = ["sales_agent","support_team","buying_team","finance_team","developer_team"];
export const KNOWLEDGE_STARTERS = [
  {
    "id": "builtin-intake-and-evidence",
    "title": "New parts enquiry: collect the right information",
    "category": "fitment",
    "partType": "general",
    "summary": "A consistent intake checklist for a customer, mechanic or repair shop seeking a replacement part.",
    "content": "Start with the customer's requested part and their vehicle year, make, model, VIN when available, and the problem they are trying to solve. Ask whether a mechanic has identified the failed component. Record an exact part number, engine or transmission code, label photograph, and relevant configuration details when available. Keep customer statements separate from independently checked information.\n\nFind the exact catalog product before discussing its price, stock, condition or included components. Record the product reference and the time of the lookup. A similar title, vehicle name or image is not a fitment confirmation. If evidence conflicts, keep the enquiry open and request review rather than guessing.\n\nClose the intake with a clear next step: who will confirm compatibility, what information is missing, and when the next update will be attempted. Do not invent a delivery deadline, diagnostic result or supplier commitment.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-brand-catalog-workflow",
    "title": "Browse by brand and open the exact product",
    "category": "general",
    "partType": "general",
    "summary": "Use the portal catalog and product record as the common reference for sales, support and content.",
    "content": "Choose the vehicle brand in the portal catalog, then search the available engine, transmission or other part records by model, year, part number or product title. Open the exact product inside the portal. If several results look similar, show the differences that are actually recorded and ask for the missing vehicle details.\n\nUse the saved product price and availability, with their source and checked time. Quote-only pricing is unknown until a real quote is recorded. An unavailable catalog or failed connection does not mean zero stock. An illustrative image must not be described as a photograph of the actual shipped unit.\n\nAdministrators can edit the product's draft and review the publication change. A private draft does not change the live product. A sales or support suggestion does not grant publishing permission. Preserve the exact record link in the CRM conversation so the next user can continue from the same evidence.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-engine-fitment",
    "title": "Engine enquiry: verify the vehicle and engine variant",
    "category": "engines",
    "partType": "engine",
    "summary": "Questions to resolve an engine match without guessing interchange compatibility.",
    "content": "Collect the vehicle identity, VIN when available, engine code or label, displacement if documented, fuel type, aspiration and the customer's existing part number. Ask the installer to identify relevant build-date, emissions, drivetrain, electronics or accessory differences using the vehicle manufacturer's service and parts information.\n\nCompare those details with the exact offered engine record and supplier documentation. Ask who performed the interchange check and retain the written evidence. Vehicle year, make and model alone should not be presented as a guarantee that every engine variant will interchange.\n\nDraft response: “I can review this engine against the vehicle details and the exact engine/part code. Please send the label or part number your mechanic has confirmed. I will identify any missing compatibility information before treating the match as confirmed.” Do not replace the bracketed review with an invented approval or claim that a VIN decoder verifies the offered used engine.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-engine-inclusions",
    "title": "Engine assemblies: explain exactly what is included",
    "category": "engines",
    "partType": "engine",
    "summary": "Avoid assumptions about accessories, sensors and other components included with an engine.",
    "content": "Ask the supplier or inventory owner for the exact included-components list for the offered unit. Record whether the description refers to an engine assembly, long block, short block or another configuration, using the supplier's own documented terminology. Do not assume that any named assembly includes every accessory shown in a reference photo.\n\nClarify recorded inclusions and exclusions for manifolds, wiring, control modules, sensors, turbocharger/supercharger equipment, fuel components and mounting hardware only where they are relevant to this enquiry. These are questions, not a standard promise that those items are supplied or reusable.\n\nGive the customer and mechanic the same written list before a purchase decision. If an item is not documented, label it “inclusion not confirmed.” Never promise that existing components can be transferred without the installer verifying the required procedure and compatibility.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-condition-mileage-history",
    "title": "Condition, mileage and testing history",
    "category": "part_history",
    "partType": "general",
    "summary": "Distinguish recorded history, supplier statements, inspected evidence and unknown facts.",
    "content": "Report mileage, donor details, test results and condition only when the exact product or supplier record contains them. State the source and date. “Supplier reported” and “independently inspected” are different evidence levels. Do not infer low mileage from appearance, vehicle year, an attractive image or a sales target.\n\nAsk for the actual unit's photos and any available testing record. Describe what the document says without extending a limited check into a guarantee of remaining service life. Record missing serial/part identifiers, unknown mileage and unknown testing history explicitly.\n\nFor “How long will it last?” explain that the available record cannot establish a specific future lifespan. Discuss the written condition description, documented tests and the applicable written warranty instead. Do not invent “like new,” “fully rebuilt,” “OEM certified” or “tested perfect” claims.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-engine-diagnostic-intake",
    "title": "Engine symptoms: prepare a mechanic handoff",
    "category": "workshop_guidance",
    "partType": "engine",
    "summary": "Collect useful diagnostic evidence while leaving diagnosis and repair specifications to a qualified mechanic.",
    "content": "Record the reported symptom in the customer's own words, when it occurs, whether the vehicle is currently in service, and any recent repairs. Ask for the mechanic's written diagnosis, diagnostic trouble codes as recorded, inspection findings and relevant test results if they exist. Do not convert a fault code or symptom alone into a confirmed engine-replacement recommendation.\n\nAsk whether the mechanic has identified the underlying cause and what must be resolved before a replacement unit is installed. Request the vehicle-specific service procedure and required checks from the installer. Do not supply invented compression values, torque settings, fluid specifications, timing procedures or bypass instructions.\n\nIf the customer reports an immediate safety concern, advise them to avoid using the vehicle until a qualified professional assesses it. Keep the parts recommendation conditional on the actual diagnosis and confirmed fitment.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-transmission-fitment",
    "title": "Transmission enquiry: confirm the exact variant",
    "category": "transmissions",
    "partType": "transmission",
    "summary": "A structured check for transmission identity, vehicle configuration and documented interchange.",
    "content": "Collect the vehicle details and VIN when available, the transmission code/label or part number, and the configuration documented by the installer. Ask whether the vehicle uses an automatic, manual, continuously variable or another transmission type; do not infer the exact unit from the model name alone.\n\nAsk the mechanic or supplier to verify relevant engine, drivetrain, build-date, connector, control-module and programming differences against the exact proposed product. Retain the written interchange evidence and who confirmed it. If the offered record omits a required code, mark the match as unconfirmed.\n\nDraft response: “Please share the transmission label or the part/code your mechanic identified. I can compare that with this exact unit's recorded details and flag anything still needing verification.” Do not promise plug-and-play operation or programming compatibility without documented confirmation.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-transmission-inclusions",
    "title": "Transmission package, controls and related components",
    "category": "transmissions",
    "partType": "transmission",
    "summary": "Resolve included parts and installer responsibilities before preparing an offer.",
    "content": "Obtain a written list of the parts included with the exact transmission offer. Where relevant, ask about the torque converter, control electronics, transfer-case relationship, shifter components, mounts, sensors and associated hardware. An item appearing in a stock image is not evidence that it is included.\n\nAsk the installer to identify any vehicle-specific programming, adaptation, cooling-system, contamination, fluid or setup work required by the applicable manufacturer procedure. Present these as review questions; do not prescribe a universal fluid, reset process or installation sequence.\n\nSeparate the price of the listed part from any independently quoted labor, programming, freight, deposits or additional components. If a charge or responsibility is not documented, request a written clarification before the customer approves the offer.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-transmission-diagnostic-intake",
    "title": "Transmission symptoms and escalation questions",
    "category": "workshop_guidance",
    "partType": "transmission",
    "summary": "Prepare evidence for the mechanic without diagnosing from a chat description.",
    "content": "Record the customer's description of shifting, engagement, noise, leaks or warning messages, the conditions under which the concern appears, and whether a workshop has inspected the vehicle. Collect the exact recorded diagnostic codes and written findings if available.\n\nAsk the mechanic to confirm the failed component and the proposed remedy using appropriate vehicle-specific diagnostics. Do not assume every shifting concern requires a replacement transmission or that replacing a control unit will resolve it. Never advise a customer to bypass a protective system or continue a risky road test to complete a sale.\n\nThe sales/support role is to coordinate the correct documented part and preserve the evidence. The mechanic remains responsible for diagnosis, safe testing and the applicable repair procedure.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-vin-and-fitment-evidence",
    "title": "VIN decoding and fitment evidence are separate checks",
    "category": "fitment",
    "partType": "general",
    "summary": "Use vehicle identity as an input to a documented product compatibility review.",
    "content": "NHTSA's public VIN decoder provides information encoded in a vehicle's VIN. It is a vehicle-identification resource, not evidence that a particular used part, configuration, connector or software version will fit. Record the decoded result and its source when it is relevant to the enquiry, and keep missing fields unknown.\n\nConfirm the offered product against the vehicle-specific parts/service information and the actual part identifier. Ask the mechanic or supplier to document the compatibility decision. A decoded vehicle identity and a catalog title should not be converted into an unconditional fitment guarantee.\n\nReference for vehicle identification: https://www.nhtsa.gov/vin-decoder . This portal does not claim to have performed a VIN lookup unless an actual connected tool or supplied record provides the result.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-workshop-handoff",
    "title": "Pre-installation handoff to a mechanic",
    "category": "workshop_guidance",
    "partType": "general",
    "summary": "Give the installer a clear record of the part, known facts and unresolved questions.",
    "content": "Prepare a handoff containing the exact product reference, customer vehicle details, confirmed part/code, condition and mileage evidence when recorded, the included-components list, supplier test documents, and the applicable written order/warranty terms. Clearly separate confirmed facts from unanswered questions.\n\nAsk the installer to verify the delivered unit's identifier and condition against the order before proceeding. The installer should use the applicable manufacturer service information for safe installation, specifications, programming and commissioning checks. This knowledge library is not a replacement for a workshop manual.\n\nRecord the installer's questions and the person responsible for answering them. Avoid promising labor coverage, compatibility, a deadline or a successful repair when the written source does not establish it.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-after-installation-concern",
    "title": "A problem after installation: capture evidence and escalate",
    "category": "customer_support",
    "partType": "general",
    "summary": "A neutral, useful support workflow for a reported part or installation issue.",
    "content": "Acknowledge the reported concern and identify the exact order and installed product. Record when the issue appeared, the customer's description, the installer's findings, relevant diagnostic records and any supplied photos or documents. Do not decide from a chat message whether the part, installation or another vehicle system caused the issue.\n\nReview the applicable written warranty/return terms and route the case to the authorized reviewer. Request only evidence relevant to the case. Preserve the original chronology and distinguish a staff-reported outcome from an approved remedy or a completed refund.\n\nDraft response: “I have recorded the issue against your order. Please share the installer's findings and the relevant part identification so our support reviewer can assess the next step under the written terms.” Do not promise an outcome or instruct the customer to perform an unsafe test.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-price-stock-faq",
    "title": "FAQ: price, availability and quote-only products",
    "category": "policies",
    "partType": "general",
    "summary": "Answer price and stock questions from the current product and recorded quote.",
    "content": "Use the exact published product record for its current displayed price and availability. If a price is absent, describe the part as requiring a quote; do not substitute a guessed price or zero. If inventory is out of stock, on backorder, unavailable or not independently verified, preserve that distinction.\n\nClarify which amount is the item price and which additional charges are actually recorded for the quote or order. Do not invent a discount, core deposit, tax amount, freight rate or installation cost. A new supplier or account balance must not be inferred from an internal investment entry.\n\nDraft response: “The current record for [exact part] shows [verified price/quote-only state] and [recorded availability], checked [time]. I will confirm any missing charges and fitment information before giving you a final offer.” Fill placeholders only with verified values.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-warranty-faq",
    "title": "FAQ: explain the applicable written warranty",
    "category": "policies",
    "partType": "general",
    "summary": "Use the order and approved policy instead of inventing universal warranty terms.",
    "content": "Find the written warranty associated with the exact product and order, together with the current approved policy and any recorded exceptions. Report the actual covered item, period, start condition, claim steps, exclusions and labor/shipping responsibilities only when the document specifies them.\n\nDo not promise a standard number of days, automatic eligibility, full labor reimbursement or a guaranteed refund merely because another product has that term. If the policy source is unavailable or conflicts with the order, escalate the discrepancy before assuring the customer.\n\nDraft response: “I can walk through the written warranty for this exact order and identify the information needed for a review. I will confirm any unclear coverage with the authorized team rather than promise a result before assessment.”",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-shipping-tracking-faq",
    "title": "FAQ: shipping updates and customer tracking",
    "category": "shipping_orders",
    "partType": "general",
    "summary": "Explain saved shipment updates without inferring carrier scans or a delivery promise.",
    "content": "Look up the customer's exact assigned order and its recorded shipment history. Report the carrier, tracking number, saved status and timestamp that are actually present. A manually entered update is staff-reported evidence. It is not an independently verified carrier scan.\n\nIf no tracking number is saved, say that it is not yet recorded; do not conclude that the parcel has or has not shipped. For an estimated arrival, use a current documented carrier/supplier estimate and label it as an estimate. Never generate a new delivery date to reassure the customer.\n\nWhen shipment Auto mode is configured and enabled, a new saved update can create a customer email and appear in the customer's own timeline. An accepted email means the provider acknowledged it, not that the customer read it. Check the exact outbox status before claiming notification success.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-delivery-damage",
    "title": "Delivery concern or visible damage",
    "category": "shipping_orders",
    "partType": "general",
    "summary": "Collect the delivery facts and route a concern without making a premature liability decision.",
    "content": "Identify the order, delivered product, recorded tracking reference and the time the concern was noticed. Ask for relevant photos of the packaging, label and product, together with the customer's description and any delivery record they have. Request no more personal information than the case needs.\n\nPreserve the evidence and route the case through the approved support process. Consult the written carrier, supplier and store instructions before advising on inspection, return authorization or disposal. Do not invent a claim deadline, tell the customer that liability is established, or promise reimbursement before an authorized decision.\n\nKeep the customer informed about the next review step and the responsible team. Record each actual update with its timestamp; a planned follow-up is not a completed resolution.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-return-dispute-review",
    "title": "Returns, cancellations and disputes: build the evidence",
    "category": "returns_disputes",
    "partType": "general",
    "summary": "Create a factual case chronology and preserve the approval boundary for remedies.",
    "content": "Start with the exact order, product, customer request and applicable written terms. Build a chronology from recorded order changes, shipment entries, communications and supplied documents. Mark who reported each fact and when. A reported “confirmed” workflow outcome does not establish payment, delivery or a completed refund.\n\nList missing evidence and the available authorized review path. Do not infer a payment-provider dispute decision, assign legal liability, create a return authorization or approve money movement through an AI draft.\n\nDraft response: “I understand the requested resolution. I have attached the recorded timeline and the documents you provided for review under the applicable terms. I will update you when the authorized team records its decision.” Replace that sentence if the records have not actually been attached or a review has not been created.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-price-objection",
    "title": "Sales objection: “The price is too high”",
    "category": "sales_objections",
    "partType": "general",
    "summary": "A respectful price discussion grounded in comparable, documented offers.",
    "content": "Ask which total or alternative the customer is comparing and what matters most: verified fitment, documented condition, included components, timing or written coverage. Compare only facts available for the exact offers. Do not make up competitor pricing or claim a higher price guarantees better quality.\n\nDraft: “I understand the price matters. We can compare the exact part/code, recorded condition, included items, freight and written warranty so you can assess the complete offer. Which of those is most important for your repair?”\n\nIf an approved alternative or discount exists, describe its actual terms. Otherwise offer to request a review or another sourced option. Do not invent scarcity, pressure the buyer with a false deadline, or offer an unapproved reduction.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-used-rebuilt-comparison",
    "title": "Sales objection: used, rebuilt or remanufactured?",
    "category": "sales_objections",
    "partType": "general",
    "summary": "Compare recorded product descriptions without inflating a part’s condition category.",
    "content": "Use the exact condition description supplied for each offered unit. Ask what work, testing or inspection is documented and what the written coverage says. Do not relabel a used part as rebuilt or remanufactured to reassure a buyer, and do not assume those terms establish identical processes across suppliers.\n\nDraft: “Let us compare the actual records for the options: identification, condition description, documented work or tests, included parts and written coverage. I will keep anything the supplier has not confirmed clearly marked.”\n\nIf a buyer needs a particular standard or certification, request that exact evidence from the supplier. An image, a category label or an AI explanation does not substitute for the document.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-trust-objection",
    "title": "Sales objection: confidence in an online parts purchase",
    "category": "sales_objections",
    "partType": "general",
    "summary": "Build confidence through verifiable records and transparent next steps.",
    "content": "Offer the exact product identifier, actual available photos, recorded condition, written terms and the store's published contact/support route. Explain the order and tracking steps that are truly implemented. Do not invent customer testimonials, supplier counts, certifications, payment guarantees or reputation scores.\n\nDraft: “You should be able to review the part and the written offer clearly. I can show the exact product details, identify what is still unconfirmed, and explain the recorded order/support process before you decide.”\n\nCustomer payment credentials belong only in the approved secure checkout. Do not request card numbers, passwords, one-time codes or API credentials in a chat to complete a sale.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-delay-rebuttal",
    "title": "Reply to a delay concern without inventing an ETA",
    "category": "customer_support",
    "partType": "general",
    "summary": "Acknowledge the impact, report the latest evidence and give an honest next step.",
    "content": "Read the exact order and shipment record first. State the most recent recorded update and its timestamp, together with what is still unknown. An old update is not evidence that nothing has happened since then, and an unrecorded carrier scan must not be invented.\n\nDraft: “I understand the delay affects your repair. The latest update currently recorded is [verified update] at [recorded time]. [Specific detail] is not yet confirmed. The next step is [actual assigned follow-up].” Do not say that a carrier was contacted or a case escalated unless that action is recorded.\n\nUse a real follow-up task when a person must check the next step. Keep the task owner and due time visible in the CRM rather than relying on an unsupported conversational promise.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-history-handoff",
    "title": "Customer history and a clean team handoff",
    "category": "part_history",
    "partType": "general",
    "summary": "Use exact linked records, permission-scoped history and clear outcomes.",
    "content": "Open the customer's contact and the exact related order, lead or assigned chat. Summarize the requested part, known vehicle details, recorded quote/order status, important dated communications, pending questions and the next responsible person. Link the source record rather than copying private tokens or unrelated customer data.\n\nLimited staff see only records their live permissions and assignments permit. A missing assigned record does not prove that no customer history exists elsewhere. Avoid joining people by a similar name alone; review exact contact identifiers before treating records as the same customer.\n\nSeparate “opened,” “follow-up planned,” “customer reported confirmed,” and an actual saved source status. Include timestamps and leave unknown outcomes unknown. Keep complaint notes factual and relevant to the case.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-supplier-sourcing",
    "title": "Buying and sourcing: request a reviewable offer",
    "category": "sourcing",
    "partType": "general",
    "summary": "A supplier evidence checklist that supports a clear, auditable purchase decision.",
    "content": "Prepare the exact vehicle/part requirement and unresolved fitment questions. Request a supplier offer identifying the unit, condition, recorded mileage or test evidence, actual photos, included components, availability-check time, price, freight, deposits and written coverage where applicable.\n\nCompare offers on the same documented scope. A catalog retail price is not a supplier purchase quote, and a previously saved listing does not establish present supplier stock. Mark missing terms and ask the responsible buyer to resolve them.\n\nThe assistant may prepare a comparison and questions. It must not claim to place a purchase order, transfer funds, contact a supplier or approve an unrecorded purchase. Use the organization's authorized buying process for the actual commitment.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-product-content",
    "title": "Product-page content and FAQ writing checklist",
    "category": "general",
    "partType": "general",
    "summary": "Create useful engine, transmission and parts copy from verified product fields.",
    "content": "Use the actual product title, brand, identifiers, documented vehicle range, condition, images, price state and stock state. Explain the recorded included-components list and the review needed for fitment. If mileage, test results, certification, compatibility or warranty details are absent, ask for them or state that they are not confirmed.\n\nUseful FAQ topics are: Which exact part is this? What is included? What vehicle details are needed to confirm fitment? Is the price a confirmed item price or quote-only? What is the recorded availability? Where can the customer see order and tracking updates? Which written terms apply? Answer each from a recorded source rather than a generic sales claim.\n\nSave copy as a private draft, review the full product layout and publish the exact approved version. Search-friendly wording must not introduce unsupported make/model coverage, performance claims, reviews or keyword-stuffed facts.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-support-chat-tone",
    "title": "Chat openings, clarification and respectful rebuttals",
    "category": "customer_support",
    "partType": "general",
    "summary": "Draft helpful replies that resolve the real question without pressure or fabricated actions.",
    "content": "Acknowledge the question, ask one or two useful missing details, and provide the next evidence-based step. Match the customer's language and familiarity with vehicle terms. Explain a necessary technical term in plain language. Treat objections as questions to resolve, not a reason to pressure the customer.\n\nOpening draft: “I can help with the part enquiry. What vehicle and part are you working on, and has a mechanic confirmed a part/code?” For an existing order, ask for the order reference and use the assigned record before reporting status.\n\nKeep suggested replies clearly marked as drafts until the staff member sends them through the actual chat control. Do not say “I checked,” “I refunded,” “I called,” or “I escalated” unless the relevant action really occurred. Do not disclose another customer's information or request payment secrets.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-reputation-recovery",
    "title": "Service recovery and customer reputation",
    "category": "customer_support",
    "partType": "general",
    "summary": "Respond to a dissatisfied customer with a factual record and an authorized next step.",
    "content": "Acknowledge the reported experience without making an unsupported liability decision. Review the exact record, identify the concrete unresolved issue, and offer the next step that is actually authorized. Keep private order, contact and payment details out of public-facing drafts.\n\nDo not fabricate reviews, imply that an external rating was checked when no review feed is connected, or promise a refund in exchange for a positive review. Keep any invitation to give feedback consistent with the approved store process.\n\nRecord the promised follow-up as real assigned work when the workflow supports it. Later report the actual recorded outcome, including an unresolved or unable-to-proceed state, instead of inventing a successful resolution.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-safety-and-unknown-specifications",
    "title": "Safety, recalls and vehicle-specific specifications",
    "category": "workshop_guidance",
    "partType": "general",
    "summary": "Know when a parts conversation needs authoritative information or professional assessment.",
    "content": "When a question involves safety-critical systems, hazardous work, an active warning or a potentially unsafe vehicle, keep the sales discussion separate from a repair diagnosis. Ask a qualified professional to assess the specific vehicle and use the applicable manufacturer procedure. Do not invent torque values, fluid types, wiring changes, programming steps or safety-system bypasses.\n\nFor a recall question, direct the reviewer to the relevant official manufacturer or NHTSA recall information and record the exact search result and date when available. This library has not performed a live recall lookup and cannot clear a vehicle or part as recall-free.\n\nAn accurate answer may be a list of the missing identifiers and the correct verification step. Do not fill a knowledge gap with a confident compatibility or safety promise.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-faq-no-vin",
    "title": "FAQ: Can you help if I do not have the VIN?",
    "category": "fitment",
    "partType": "general",
    "summary": "Can you help if I do not have the VIN?. A source-checked response and an explicit follow-up for the responsible team.",
    "content": "CUSTOMER / TEAM RESPONSE DRAFT\nYes, we can record your enquiry. Please provide the year, make, model and exact part number or label photo available to you. The compatibility review will show which details are still missing.\n\nCHECK THE EXACT RECORD\nKeep VIN unknown if it was not supplied. Ask the installer for engine/transmission codes, build information or a verified parts reference. Do not choose a similar listing as a confirmed match.\n\nNEXT ACTION AND HISTORY\nSave the enquiry with fitment unconfirmed and assign the missing-information follow-up.\n\nUSAGE\nReplace bracketed details only with verified information from the actual product, order, written policy or customer conversation. This is internal guidance, not a promise about inventory, compatibility, a refund, warranty coverage or delivery. A draft has not been sent and a suggested action has not been performed.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-faq-part-number",
    "title": "FAQ: What if the part numbers look different?",
    "category": "fitment",
    "partType": "general",
    "summary": "What if the part numbers look different?. A source-checked response and an explicit follow-up for the responsible team.",
    "content": "CUSTOMER / TEAM RESPONSE DRAFT\nPlease send both identifiers exactly as printed. We can ask the responsible parts specialist to check the documented relationship before confirming this offer.\n\nCHECK THE EXACT RECORD\nRetain letters, suffixes, punctuation, label images and supplier references. A visually similar code or a claimed replacement number is not enough without documented interchange evidence.\n\nNEXT ACTION AND HISTORY\nRecord who verified the match, the source and date, or leave the match unresolved.\n\nUSAGE\nReplace bracketed details only with verified information from the actual product, order, written policy or customer conversation. This is internal guidance, not a promise about inventory, compatibility, a refund, warranty coverage or delivery. A draft has not been sent and a suggested action has not been performed.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-faq-modified-vehicle",
    "title": "FAQ: Will the part fit a modified or swapped vehicle?",
    "category": "fitment",
    "partType": "general",
    "summary": "Will the part fit a modified or swapped vehicle?. A source-checked response and an explicit follow-up for the responsible team.",
    "content": "CUSTOMER / TEAM RESPONSE DRAFT\nPlease tell us about the current engine, transmission and any relevant modifications. We need the installed configuration, not only the vehicle description from registration.\n\nCHECK THE EXACT RECORD\nKeep original vehicle identity separate from current installed components. Request the mechanic’s exact requirement and documented compatibility review.\n\nNEXT ACTION AND HISTORY\nAssign a specialist fitment review; do not promise a custom conversion or installation result.\n\nUSAGE\nReplace bracketed details only with verified information from the actual product, order, written policy or customer conversation. This is internal guidance, not a promise about inventory, compatibility, a refund, warranty coverage or delivery. A draft has not been sent and a suggested action has not been performed.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-faq-actual-photos",
    "title": "FAQ: Are these photos of the actual unit?",
    "category": "part_history",
    "partType": "general",
    "summary": "Are these photos of the actual unit?. A source-checked response and an explicit follow-up for the responsible team.",
    "content": "CUSTOMER / TEAM RESPONSE DRAFT\nI can identify whether each image is labeled as an actual-unit photo or a reference image. If the actual unit has not been photographed, I will make that clear and request the available evidence.\n\nCHECK THE EXACT RECORD\nCheck image provenance and the exact inventory/supplier identifier. A generated image, stock image or similar unit must not be represented as the item that will ship.\n\nNEXT ACTION AND HISTORY\nAttach verified photos to the product record with their source and update the enquiry.\n\nUSAGE\nReplace bracketed details only with verified information from the actual product, order, written policy or customer conversation. This is internal guidance, not a promise about inventory, compatibility, a refund, warranty coverage or delivery. A draft has not been sent and a suggested action has not been performed.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-faq-availability-recheck",
    "title": "FAQ: Is this part still available?",
    "category": "sourcing",
    "partType": "general",
    "summary": "Is this part still available?. A source-checked response and an explicit follow-up for the responsible team.",
    "content": "CUSTOMER / TEAM RESPONSE DRAFT\nThe saved availability is [recorded state], checked at [time]. If a current supplier check is required, I will keep the offer pending until that result is recorded.\n\nCHECK THE EXACT RECORD\nDistinguish catalog state, a current supplier response, and a reserved unit. A failed connection or missing count does not establish availability or zero stock.\n\nNEXT ACTION AND HISTORY\nRecord the actual stock check and whether any reservation was confirmed.\n\nUSAGE\nReplace bracketed details only with verified information from the actual product, order, written policy or customer conversation. This is internal guidance, not a promise about inventory, compatibility, a refund, warranty coverage or delivery. A draft has not been sent and a suggested action has not been performed.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-faq-quote-expiry",
    "title": "FAQ: How long is my quoted price valid?",
    "category": "payments_quotes",
    "partType": "general",
    "summary": "How long is my quoted price valid?. A source-checked response and an explicit follow-up for the responsible team.",
    "content": "CUSTOMER / TEAM RESPONSE DRAFT\nI will check the validity terms on your exact written quote. If no expiry or reservation term is recorded, I will ask for clarification rather than invent a deadline.\n\nCHECK THE EXACT RECORD\nOpen the quote version, product, quantity, charges, written validity and approval history. Do not carry an expired or changed quote into a new order without review.\n\nNEXT ACTION AND HISTORY\nSave the approved revised quote and explain the differences before acceptance.\n\nUSAGE\nReplace bracketed details only with verified information from the actual product, order, written policy or customer conversation. This is internal guidance, not a promise about inventory, compatibility, a refund, warranty coverage or delivery. A draft has not been sent and a suggested action has not been performed.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-faq-total-price",
    "title": "FAQ: What is included in the total price?",
    "category": "payments_quotes",
    "partType": "general",
    "summary": "What is included in the total price?. A source-checked response and an explicit follow-up for the responsible team.",
    "content": "CUSTOMER / TEAM RESPONSE DRAFT\nThe written offer should show the part price and each applicable shipping, handling, deposit, discount and tax amount separately. I can explain the recorded total and any unconfirmed charge.\n\nCHECK THE EXACT RECORD\nRead the current quote/order and its calculation, currency and included items. Do not derive taxes, fees or discounts from a generic knowledge article.\n\nNEXT ACTION AND HISTORY\nResolve missing charges with the authorized team and provide the revised written offer.\n\nUSAGE\nReplace bracketed details only with verified information from the actual product, order, written policy or customer conversation. This is internal guidance, not a promise about inventory, compatibility, a refund, warranty coverage or delivery. A draft has not been sent and a suggested action has not been performed.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-faq-discount-approval",
    "title": "FAQ: Can you offer a discount or a trade price?",
    "category": "payments_quotes",
    "partType": "general",
    "summary": "Can you offer a discount or a trade price?. A source-checked response and an explicit follow-up for the responsible team.",
    "content": "CUSTOMER / TEAM RESPONSE DRAFT\nI can submit the requested price for review and show the approved result. I will not promise a discount or account benefit that has not been authorized.\n\nCHECK THE EXACT RECORD\nCheck current quote, margin visibility allowed to this user, approved pricing rules and the customer’s actual account terms.\n\nNEXT ACTION AND HISTORY\nRecord the requested and approved prices separately, with reviewer and timestamp.\n\nUSAGE\nReplace bracketed details only with verified information from the actual product, order, written policy or customer conversation. This is internal guidance, not a promise about inventory, compatibility, a refund, warranty coverage or delivery. A draft has not been sent and a suggested action has not been performed.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-faq-core-deposit",
    "title": "FAQ: Does this order include a core deposit?",
    "category": "payments_quotes",
    "partType": "general",
    "summary": "Does this order include a core deposit?. A source-checked response and an explicit follow-up for the responsible team.",
    "content": "CUSTOMER / TEAM RESPONSE DRAFT\nI will check whether this exact offer includes a core deposit and provide the written conditions, amount and return process if applicable.\n\nCHECK THE EXACT RECORD\nDo not assume every part requires a core. Verify amount, eligible returned unit, condition requirements, deadline, freight responsibility and the source of the terms.\n\nNEXT ACTION AND HISTORY\nKeep deposit and potential refund separate in the order and explain only the recorded conditions.\n\nUSAGE\nReplace bracketed details only with verified information from the actual product, order, written policy or customer conversation. This is internal guidance, not a promise about inventory, compatibility, a refund, warranty coverage or delivery. A draft has not been sent and a suggested action has not been performed.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-faq-core-return",
    "title": "FAQ: How do I return a core and track its refund?",
    "category": "returns_disputes",
    "partType": "general",
    "summary": "How do I return a core and track its refund?. A source-checked response and an explicit follow-up for the responsible team.",
    "content": "CUSTOMER / TEAM RESPONSE DRAFT\nPlease use the return instructions approved for your order. We can track the authorization, carrier reference, receipt and the actual refund decision in the case.\n\nCHECK THE EXACT RECORD\nVerify the core identifier, authorization, supplier instructions, shipment and inspection evidence. Receipt of a package is not automatic refund approval.\n\nNEXT ACTION AND HISTORY\nAssign the next review and report confirmed amounts and payment references only.\n\nUSAGE\nReplace bracketed details only with verified information from the actual product, order, written policy or customer conversation. This is internal guidance, not a promise about inventory, compatibility, a refund, warranty coverage or delivery. A draft has not been sent and a suggested action has not been performed.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-faq-payment-methods",
    "title": "FAQ: Which payment methods can I use?",
    "category": "payments_quotes",
    "partType": "general",
    "summary": "Which payment methods can I use?. A source-checked response and an explicit follow-up for the responsible team.",
    "content": "CUSTOMER / TEAM RESPONSE DRAFT\nUse the payment choices currently offered by our approved checkout for this order. I can help identify that secure route and the recorded payment status.\n\nCHECK THE EXACT RECORD\nDo not invent financing, installment plans, escrow, bank details or supported cards. Never collect card numbers, security codes, passwords or one-time codes in chat or notes.\n\nNEXT ACTION AND HISTORY\nLink the approved checkout or route a payment problem to the authorized team.\n\nUSAGE\nReplace bracketed details only with verified information from the actual product, order, written policy or customer conversation. This is internal guidance, not a promise about inventory, compatibility, a refund, warranty coverage or delivery. A draft has not been sent and a suggested action has not been performed.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-faq-payment-pending",
    "title": "FAQ: I paid; why does my order still show pending?",
    "category": "payments_quotes",
    "partType": "general",
    "summary": "I paid; why does my order still show pending?. A source-checked response and an explicit follow-up for the responsible team.",
    "content": "CUSTOMER / TEAM RESPONSE DRAFT\nI understand you want confirmation. I will compare your order with the payment status actually recorded by the payment system. A screenshot or pending bank entry alone does not confirm settlement.\n\nCHECK THE EXACT RECORD\nCheck exact order/payment references and provider status without requesting sensitive credentials. Keep authorization, capture, failed payment and refund states distinct.\n\nNEXT ACTION AND HISTORY\nAssign finance review if records disagree and give the customer the next recorded update.\n\nUSAGE\nReplace bracketed details only with verified information from the actual product, order, written policy or customer conversation. This is internal guidance, not a promise about inventory, compatibility, a refund, warranty coverage or delivery. A draft has not been sent and a suggested action has not been performed.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-faq-invoice-correction",
    "title": "FAQ: Can you correct the invoice or billing information?",
    "category": "payments_quotes",
    "partType": "general",
    "summary": "Can you correct the invoice or billing information?. A source-checked response and an explicit follow-up for the responsible team.",
    "content": "CUSTOMER / TEAM RESPONSE DRAFT\nPlease identify the order and the information that needs correction. The authorized team can review the requested change and issue the appropriate recorded document.\n\nCHECK THE EXACT RECORD\nVerify the requester’s access, existing invoice and payment status. Preserve the prior invoice and do not silently change paid amounts or another customer’s information.\n\nNEXT ACTION AND HISTORY\nRecord the request, approval, revised reference and any unresolved accounting question.\n\nUSAGE\nReplace bracketed details only with verified information from the actual product, order, written policy or customer conversation. This is internal guidance, not a promise about inventory, compatibility, a refund, warranty coverage or delivery. A draft has not been sent and a suggested action has not been performed.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-faq-tax-exemption",
    "title": "FAQ: Can my business use tax-exempt purchasing?",
    "category": "payments_quotes",
    "partType": "general",
    "summary": "Can my business use tax-exempt purchasing?. A source-checked response and an explicit follow-up for the responsible team.",
    "content": "CUSTOMER / TEAM RESPONSE DRAFT\nThe finance team can review the documents and requirements applicable to this order. I cannot confirm an exemption until that review is recorded.\n\nCHECK THE EXACT RECORD\nUse the company’s approved document process. Do not quote a tax rate or determine eligibility from the customer’s business name alone.\n\nNEXT ACTION AND HISTORY\nKeep the order’s recorded tax treatment and the finance decision linked.\n\nUSAGE\nReplace bracketed details only with verified information from the actual product, order, written policy or customer conversation. This is internal guidance, not a promise about inventory, compatibility, a refund, warranty coverage or delivery. A draft has not been sent and a suggested action has not been performed.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-faq-shipping-cost",
    "title": "FAQ: How is shipping quoted for a large part?",
    "category": "shipping_orders",
    "partType": "general",
    "summary": "How is shipping quoted for a large part?. A source-checked response and an explicit follow-up for the responsible team.",
    "content": "CUSTOMER / TEAM RESPONSE DRAFT\nPlease provide the delivery location and whether unloading or other delivery services are needed. We will use the actual carrier or supplier quote for this shipment.\n\nCHECK THE EXACT RECORD\nVerify destination, residential/commercial details, freight dimensions where recorded, requested services and written quote. Do not promise free freight or universal delivery coverage.\n\nNEXT ACTION AND HISTORY\nSave the quoted shipping services and charges before order approval.\n\nUSAGE\nReplace bracketed details only with verified information from the actual product, order, written policy or customer conversation. This is internal guidance, not a promise about inventory, compatibility, a refund, warranty coverage or delivery. A draft has not been sent and a suggested action has not been performed.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-faq-liftgate",
    "title": "FAQ: Do I need a liftgate or a loading dock?",
    "category": "shipping_orders",
    "partType": "general",
    "summary": "Do I need a liftgate or a loading dock?. A source-checked response and an explicit follow-up for the responsible team.",
    "content": "CUSTOMER / TEAM RESPONSE DRAFT\nPlease tell us how the delivery site can receive the shipment. We will confirm the handling services on the actual freight booking before describing them as included.\n\nCHECK THE EXACT RECORD\nAsk the receiver and carrier about unloading arrangements, access, appointments and equipment. Do not provide unsafe unloading instructions or assume a liftgate is included.\n\nNEXT ACTION AND HISTORY\nRecord the agreed service, responsible contact and any extra quoted charge.\n\nUSAGE\nReplace bracketed details only with verified information from the actual product, order, written policy or customer conversation. This is internal guidance, not a promise about inventory, compatibility, a refund, warranty coverage or delivery. A draft has not been sent and a suggested action has not been performed.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-faq-delivery-time",
    "title": "FAQ: When will my order arrive?",
    "category": "shipping_orders",
    "partType": "general",
    "summary": "When will my order arrive?. A source-checked response and an explicit follow-up for the responsible team.",
    "content": "CUSTOMER / TEAM RESPONSE DRAFT\nThe latest recorded shipment information is [verified update] at [time]. If the carrier provides an estimate, I will label it as an estimate and explain any unconfirmed step.\n\nCHECK THE EXACT RECORD\nCheck dispatch, tracking and carrier evidence for the exact shipment. Separate a label-created event from actual carrier possession and delivery.\n\nNEXT ACTION AND HISTORY\nAssign a real follow-up when an expected event is missing; do not invent a delivery date.\n\nUSAGE\nReplace bracketed details only with verified information from the actual product, order, written policy or customer conversation. This is internal guidance, not a promise about inventory, compatibility, a refund, warranty coverage or delivery. A draft has not been sent and a suggested action has not been performed.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-faq-tracking-no-scan",
    "title": "FAQ: Why has my tracking number not updated?",
    "category": "shipping_orders",
    "partType": "general",
    "summary": "Why has my tracking number not updated?. A source-checked response and an explicit follow-up for the responsible team.",
    "content": "CUSTOMER / TEAM RESPONSE DRAFT\nI can see the latest event recorded for [tracking reference]. I will check the next responsible step; I cannot infer where the shipment is when a current scan is unavailable.\n\nCHECK THE EXACT RECORD\nConfirm the correct carrier/tracking pair, event time, booking and handover evidence. Do not say the carrier was contacted unless a real contact is recorded.\n\nNEXT ACTION AND HISTORY\nRecord the investigation owner and update the customer from verified events.\n\nUSAGE\nReplace bracketed details only with verified information from the actual product, order, written policy or customer conversation. This is internal guidance, not a promise about inventory, compatibility, a refund, warranty coverage or delivery. A draft has not been sent and a suggested action has not been performed.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-faq-split-shipment",
    "title": "FAQ: Will all items arrive together?",
    "category": "shipping_orders",
    "partType": "general",
    "summary": "Will all items arrive together?. A source-checked response and an explicit follow-up for the responsible team.",
    "content": "CUSTOMER / TEAM RESPONSE DRAFT\nI will review the shipment references attached to each item. If the order is split, we will show the confirmed tracking and status for each shipment separately.\n\nCHECK THE EXACT RECORD\nMatch each item and quantity to a real shipment. One delivered shipment does not prove the entire order has arrived.\n\nNEXT ACTION AND HISTORY\nKeep outstanding items visible and record actual receipt confirmations.\n\nUSAGE\nReplace bracketed details only with verified information from the actual product, order, written policy or customer conversation. This is internal guidance, not a promise about inventory, compatibility, a refund, warranty coverage or delivery. A draft has not been sent and a suggested action has not been performed.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-faq-change-address",
    "title": "FAQ: Can I change the shipping address?",
    "category": "shipping_orders",
    "partType": "general",
    "summary": "Can I change the shipping address?. A source-checked response and an explicit follow-up for the responsible team.",
    "content": "CUSTOMER / TEAM RESPONSE DRAFT\nWe can review the requested address change against the current fulfillment stage. I will confirm the change only after the authorized update or carrier acceptance is recorded.\n\nCHECK THE EXACT RECORD\nVerify the requester and exact order, capture the proposed address, and check dispatch status and any quoted redirection cost. Do not expose or overwrite an unrelated address.\n\nNEXT ACTION AND HISTORY\nRetain old and approved new details in the audit history and notify the responsible fulfillment team through the supported workflow.\n\nUSAGE\nReplace bracketed details only with verified information from the actual product, order, written policy or customer conversation. This is internal guidance, not a promise about inventory, compatibility, a refund, warranty coverage or delivery. A draft has not been sent and a suggested action has not been performed.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-faq-pickup",
    "title": "FAQ: Can I collect the part in person?",
    "category": "shipping_orders",
    "partType": "general",
    "summary": "Can I collect the part in person?. A source-checked response and an explicit follow-up for the responsible team.",
    "content": "CUSTOMER / TEAM RESPONSE DRAFT\nI will check whether collection is actually available for this exact unit and obtain the approved location, appointment and release instructions.\n\nCHECK THE EXACT RECORD\nDo not substitute the company mailing address for a supplier pickup point. Verify unit location, payment/release status and approved receiver identification requirements.\n\nNEXT ACTION AND HISTORY\nRecord the confirmed appointment and instructions before telling the customer to travel.\n\nUSAGE\nReplace bracketed details only with verified information from the actual product, order, written policy or customer conversation. This is internal guidance, not a promise about inventory, compatibility, a refund, warranty coverage or delivery. A draft has not been sent and a suggested action has not been performed.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-faq-international",
    "title": "FAQ: Can you ship outside the usual service area?",
    "category": "shipping_orders",
    "partType": "general",
    "summary": "Can you ship outside the usual service area?. A source-checked response and an explicit follow-up for the responsible team.",
    "content": "CUSTOMER / TEAM RESPONSE DRAFT\nThe buying or shipping team can review the actual destination and available carrier service. Any offer must identify the documented shipping scope and outstanding requirements.\n\nCHECK THE EXACT RECORD\nDo not invent international coverage, customs charges, legal eligibility or delivery commitments. Use the actual authorized carrier and company process.\n\nNEXT ACTION AND HISTORY\nKeep the request pending until a written shipping offer is approved.\n\nUSAGE\nReplace bracketed details only with verified information from the actual product, order, written policy or customer conversation. This is internal guidance, not a promise about inventory, compatibility, a refund, warranty coverage or delivery. A draft has not been sent and a suggested action has not been performed.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-faq-delivered-missing",
    "title": "FAQ: Tracking says delivered but I cannot find the part",
    "category": "customer_support",
    "partType": "general",
    "summary": "Tracking says delivered but I cannot find the part. A source-checked response and an explicit follow-up for the responsible team.",
    "content": "CUSTOMER / TEAM RESPONSE DRAFT\nI understand the concern. We will review the exact delivery event, receiver details available to the authorized team, and the information you provide about the site.\n\nCHECK THE EXACT RECORD\nCheck carrier proof of delivery, shipment count and delivery address. Do not accuse the customer, disclose another receiver’s private details or promise compensation before review.\n\nNEXT ACTION AND HISTORY\nOpen a documented support case with evidence and an assigned investigation owner.\n\nUSAGE\nReplace bracketed details only with verified information from the actual product, order, written policy or customer conversation. This is internal guidance, not a promise about inventory, compatibility, a refund, warranty coverage or delivery. A draft has not been sent and a suggested action has not been performed.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-faq-wrong-unit",
    "title": "FAQ: What should I do if the delivered part looks wrong?",
    "category": "returns_disputes",
    "partType": "general",
    "summary": "What should I do if the delivered part looks wrong?. A source-checked response and an explicit follow-up for the responsible team.",
    "content": "CUSTOMER / TEAM RESPONSE DRAFT\nPlease share the order reference and the delivered unit’s label/photos through the approved support channel. We will compare them with the exact ordered item before deciding the next step.\n\nCHECK THE EXACT RECORD\nRetain packaging and identifiers where practical. Compare ordered code, agreed inclusions and delivered evidence; do not guess interchange or advise installation of an unverified unit.\n\nNEXT ACTION AND HISTORY\nCreate the case, assign review and provide only approved return or replacement instructions.\n\nUSAGE\nReplace bracketed details only with verified information from the actual product, order, written policy or customer conversation. This is internal guidance, not a promise about inventory, compatibility, a refund, warranty coverage or delivery. A draft has not been sent and a suggested action has not been performed.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-faq-cancellation",
    "title": "FAQ: Can I cancel before the part ships?",
    "category": "returns_disputes",
    "partType": "general",
    "summary": "Can I cancel before the part ships?. A source-checked response and an explicit follow-up for the responsible team.",
    "content": "CUSTOMER / TEAM RESPONSE DRAFT\nWe can review your cancellation request against the actual order stage and applicable written terms. A request is not complete until the authorized decision and any payment action are recorded.\n\nCHECK THE EXACT RECORD\nCheck supplier commitment, dispatch, charges and the exact cancellation terms. Do not invent a cancellation fee, deadline or guaranteed refund.\n\nNEXT ACTION AND HISTORY\nSave the request time, responsible reviewer, decision and any payment reference.\n\nUSAGE\nReplace bracketed details only with verified information from the actual product, order, written policy or customer conversation. This is internal guidance, not a promise about inventory, compatibility, a refund, warranty coverage or delivery. A draft has not been sent and a suggested action has not been performed.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-faq-refund-timing",
    "title": "FAQ: When will my approved refund appear?",
    "category": "returns_disputes",
    "partType": "general",
    "summary": "When will my approved refund appear?. A source-checked response and an explicit follow-up for the responsible team.",
    "content": "CUSTOMER / TEAM RESPONSE DRAFT\nI can show the refund amount and status recorded for your order. The payment provider’s recorded information will guide any expected processing window; I will not invent a bank posting date.\n\nCHECK THE EXACT RECORD\nSeparate requested, approved, submitted, failed and confirmed refund states. Use exact transaction references and avoid promising that approval means the funds already arrived.\n\nNEXT ACTION AND HISTORY\nAssign finance follow-up when the provider acknowledgment is absent or inconsistent.\n\nUSAGE\nReplace bracketed details only with verified information from the actual product, order, written policy or customer conversation. This is internal guidance, not a promise about inventory, compatibility, a refund, warranty coverage or delivery. A draft has not been sent and a suggested action has not been performed.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-faq-warranty-claim",
    "title": "FAQ: What information is needed for a warranty review?",
    "category": "returns_disputes",
    "partType": "general",
    "summary": "What information is needed for a warranty review?. A source-checked response and an explicit follow-up for the responsible team.",
    "content": "CUSTOMER / TEAM RESPONSE DRAFT\nPlease provide the order reference, the reported issue, when it appeared and any relevant installer findings. The reviewer will use the written terms associated with your order.\n\nCHECK THE EXACT RECORD\nRequest relevant evidence, not payment secrets. Keep the claimed cause separate from confirmed diagnosis. Do not infer eligibility, exclusions or labor coverage from a general template.\n\nNEXT ACTION AND HISTORY\nRecord the case, documents, missing information, assigned reviewer and actual decision.\n\nUSAGE\nReplace bracketed details only with verified information from the actual product, order, written policy or customer conversation. This is internal guidance, not a promise about inventory, compatibility, a refund, warranty coverage or delivery. A draft has not been sent and a suggested action has not been performed.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-faq-labor-coverage",
    "title": "FAQ: Does the warranty cover labor or other expenses?",
    "category": "policies",
    "partType": "general",
    "summary": "Does the warranty cover labor or other expenses?. A source-checked response and an explicit follow-up for the responsible team.",
    "content": "CUSTOMER / TEAM RESPONSE DRAFT\nI will locate the exact written terms for your purchase and identify what they say about each requested expense. If the wording is unclear, I will request an authorized explanation.\n\nCHECK THE EXACT RECORD\nDo not assume coverage for removal, reinstallation, towing, fluids, programming, rental vehicles or consequential costs. Avoid inventing a blanket exclusion as well.\n\nNEXT ACTION AND HISTORY\nLink the applicable term and record the reviewer’s specific answer.\n\nUSAGE\nReplace bracketed details only with verified information from the actual product, order, written policy or customer conversation. This is internal guidance, not a promise about inventory, compatibility, a refund, warranty coverage or delivery. A draft has not been sent and a suggested action has not been performed.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-faq-engine-code",
    "title": "FAQ: Which engine details do you need?",
    "category": "engines",
    "partType": "engine",
    "summary": "Which engine details do you need?. A source-checked response and an explicit follow-up for the responsible team.",
    "content": "CUSTOMER / TEAM RESPONSE DRAFT\nPlease provide the vehicle details and exact engine code or label identified by your mechanic. We can compare those with the offered engine’s documented configuration.\n\nCHECK THE EXACT RECORD\nAsk about relevant build, fuel, aspiration, emissions and electronics differences only as verification questions. Do not invent interchange compatibility from displacement alone.\n\nNEXT ACTION AND HISTORY\nSave the mechanic/supplier compatibility evidence with the exact product.\n\nUSAGE\nReplace bracketed details only with verified information from the actual product, order, written policy or customer conversation. This is internal guidance, not a promise about inventory, compatibility, a refund, warranty coverage or delivery. A draft has not been sent and a suggested action has not been performed.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-faq-engine-mileage",
    "title": "FAQ: Can you guarantee the engine mileage?",
    "category": "engines",
    "partType": "engine",
    "summary": "Can you guarantee the engine mileage?. A source-checked response and an explicit follow-up for the responsible team.",
    "content": "CUSTOMER / TEAM RESPONSE DRAFT\nI can tell you what mileage is recorded for the exact unit, who supplied it and which supporting record is available. If that evidence is missing, the mileage remains unconfirmed.\n\nCHECK THE EXACT RECORD\nDo not convert a donor vehicle claim, appearance or age into independently verified engine mileage. Preserve the source wording and any uncertainty.\n\nNEXT ACTION AND HISTORY\nRequest missing evidence and record the approved description in the offer.\n\nUSAGE\nReplace bracketed details only with verified information from the actual product, order, written policy or customer conversation. This is internal guidance, not a promise about inventory, compatibility, a refund, warranty coverage or delivery. A draft has not been sent and a suggested action has not been performed.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-faq-engine-test",
    "title": "FAQ: Has the engine been compression or leak-down tested?",
    "category": "engines",
    "partType": "engine",
    "summary": "Has the engine been compression or leak-down tested?. A source-checked response and an explicit follow-up for the responsible team.",
    "content": "CUSTOMER / TEAM RESPONSE DRAFT\nI can check whether the exact engine has a documented test report and share the verified details that are available. I will not describe a test as performed without that record.\n\nCHECK THE EXACT RECORD\nRecord test type, unit identifier, date, source and actual results. A partial inspection should not become a guarantee of condition or remaining lifespan.\n\nNEXT ACTION AND HISTORY\nAsk a qualified reviewer to interpret vehicle-specific results and identify unanswered questions.\n\nUSAGE\nReplace bracketed details only with verified information from the actual product, order, written policy or customer conversation. This is internal guidance, not a promise about inventory, compatibility, a refund, warranty coverage or delivery. A draft has not been sent and a suggested action has not been performed.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-faq-engine-package",
    "title": "FAQ: Does an engine include the turbo, ECU or accessories?",
    "category": "engines",
    "partType": "engine",
    "summary": "Does an engine include the turbo, ECU or accessories?. A source-checked response and an explicit follow-up for the responsible team.",
    "content": "CUSTOMER / TEAM RESPONSE DRAFT\nThe exact offer’s included-components list controls what is supplied. I will separate confirmed inclusions, exclusions and components still awaiting confirmation.\n\nCHECK THE EXACT RECORD\nCheck actual unit photos and written supplier scope. Do not treat all items visible on a reference image as included or assume existing accessories can be transferred.\n\nNEXT ACTION AND HISTORY\nObtain the complete written list and share it with the customer and installer.\n\nUSAGE\nReplace bracketed details only with verified information from the actual product, order, written policy or customer conversation. This is internal guidance, not a promise about inventory, compatibility, a refund, warranty coverage or delivery. A draft has not been sent and a suggested action has not been performed.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-faq-engine-used-reman",
    "title": "FAQ: Is this engine used, rebuilt or remanufactured?",
    "category": "engines",
    "partType": "engine",
    "summary": "Is this engine used, rebuilt or remanufactured?. A source-checked response and an explicit follow-up for the responsible team.",
    "content": "CUSTOMER / TEAM RESPONSE DRAFT\nI will use the condition and preparation description documented for this exact product. If rebuilding or remanufacturing is claimed, we should identify the supporting provider record.\n\nCHECK THE EXACT RECORD\nDo not relabel a used assembly as rebuilt, certified or like new without evidence. Compare the actual documented scope and written terms.\n\nNEXT ACTION AND HISTORY\nSave the source-backed condition wording and any unresolved question.\n\nUSAGE\nReplace bracketed details only with verified information from the actual product, order, written policy or customer conversation. This is internal guidance, not a promise about inventory, compatibility, a refund, warranty coverage or delivery. A draft has not been sent and a suggested action has not been performed.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-faq-transmission-type",
    "title": "FAQ: How do I identify my transmission?",
    "category": "transmissions",
    "partType": "transmission",
    "summary": "How do I identify my transmission?. A source-checked response and an explicit follow-up for the responsible team.",
    "content": "CUSTOMER / TEAM RESPONSE DRAFT\nPlease share the transmission label/code or the exact part reference your mechanic has identified, together with the vehicle details. We will use those facts for the match review.\n\nCHECK THE EXACT RECORD\nAutomatic, manual, CVT and dual-clutch descriptions alone do not identify every configuration. Check documented drivetrain, build and control differences.\n\nNEXT ACTION AND HISTORY\nHold compatibility confirmation until the exact proposed unit is verified.\n\nUSAGE\nReplace bracketed details only with verified information from the actual product, order, written policy or customer conversation. This is internal guidance, not a promise about inventory, compatibility, a refund, warranty coverage or delivery. A draft has not been sent and a suggested action has not been performed.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-faq-transmission-converter",
    "title": "FAQ: Is the torque converter or control module included?",
    "category": "transmissions",
    "partType": "transmission",
    "summary": "Is the torque converter or control module included?. A source-checked response and an explicit follow-up for the responsible team.",
    "content": "CUSTOMER / TEAM RESPONSE DRAFT\nI will check the exact supplier offer and identify whether those components are included, excluded or unconfirmed.\n\nCHECK THE EXACT RECORD\nRead package scope, actual unit images and item references. Do not assume a transmission assembly includes every associated electronic or drivetrain component.\n\nNEXT ACTION AND HISTORY\nProvide a written inclusion list before the customer approves the offer.\n\nUSAGE\nReplace bracketed details only with verified information from the actual product, order, written policy or customer conversation. This is internal guidance, not a promise about inventory, compatibility, a refund, warranty coverage or delivery. A draft has not been sent and a suggested action has not been performed.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-faq-transmission-programming",
    "title": "FAQ: Will the transmission need programming?",
    "category": "transmissions",
    "partType": "transmission",
    "summary": "Will the transmission need programming?. A source-checked response and an explicit follow-up for the responsible team.",
    "content": "CUSTOMER / TEAM RESPONSE DRAFT\nYour installer should verify the programming and setup requirements for the vehicle and exact replacement unit using the applicable manufacturer information.\n\nCHECK THE EXACT RECORD\nCollect relevant module/code details and the installer’s assessment. Do not promise plug-and-play compatibility, a universal reset or a particular software service without evidence.\n\nNEXT ACTION AND HISTORY\nRecord who will perform any verified required work and whether its cost is separately quoted.\n\nUSAGE\nReplace bracketed details only with verified information from the actual product, order, written policy or customer conversation. This is internal guidance, not a promise about inventory, compatibility, a refund, warranty coverage or delivery. A draft has not been sent and a suggested action has not been performed.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-faq-transmission-service",
    "title": "FAQ: Which fluid and installation procedure should be used?",
    "category": "workshop_guidance",
    "partType": "transmission",
    "summary": "Which fluid and installation procedure should be used?. A source-checked response and an explicit follow-up for the responsible team.",
    "content": "CUSTOMER / TEAM RESPONSE DRAFT\nPlease ask the installer to use the vehicle-specific manufacturer service information and the applicable written supply terms for this exact unit.\n\nCHECK THE EXACT RECORD\nDo not invent fluid specifications, capacity, torque values, adaptation steps or a universal cooler procedure. Record the relevant questions for a qualified installer.\n\nNEXT ACTION AND HISTORY\nAttach the actual installation/service references supplied by the responsible professional.\n\nUSAGE\nReplace bracketed details only with verified information from the actual product, order, written policy or customer conversation. This is internal guidance, not a promise about inventory, compatibility, a refund, warranty coverage or delivery. A draft has not been sent and a suggested action has not been performed.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-faq-transfer-case",
    "title": "FAQ: How do I match a transfer case?",
    "category": "parts_catalog",
    "partType": "general",
    "summary": "How do I match a transfer case?. A source-checked response and an explicit follow-up for the responsible team.",
    "content": "CUSTOMER / TEAM RESPONSE DRAFT\nPlease provide the exact unit identifier and the vehicle/drivetrain details confirmed by your installer. We can compare those with the offered product record.\n\nCHECK THE EXACT RECORD\nAsk the specialist to verify applicable transmission, connector, control and configuration differences. Similar appearance is not a documented match.\n\nNEXT ACTION AND HISTORY\nKeep the compatibility decision and verified inclusions linked to the product.\n\nUSAGE\nReplace bracketed details only with verified information from the actual product, order, written policy or customer conversation. This is internal guidance, not a promise about inventory, compatibility, a refund, warranty coverage or delivery. A draft has not been sent and a suggested action has not been performed.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-faq-differential-axle",
    "title": "FAQ: What is needed for a differential or axle enquiry?",
    "category": "parts_catalog",
    "partType": "general",
    "summary": "What is needed for a differential or axle enquiry?. A source-checked response and an explicit follow-up for the responsible team.",
    "content": "CUSTOMER / TEAM RESPONSE DRAFT\nPlease provide the relevant axle/differential tag or part number and the configuration your installer requires. We will keep any unknown ratio or option clearly unconfirmed.\n\nCHECK THE EXACT RECORD\nVerify position, configuration, recorded ratio and options against actual supplier evidence and vehicle-specific parts information.\n\nNEXT ACTION AND HISTORY\nRequest the specialist’s written match before preparing a confirmed offer.\n\nUSAGE\nReplace bracketed details only with verified information from the actual product, order, written policy or customer conversation. This is internal guidance, not a promise about inventory, compatibility, a refund, warranty coverage or delivery. A draft has not been sent and a suggested action has not been performed.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-faq-driveshaft",
    "title": "FAQ: Can you identify a driveshaft or CV assembly?",
    "category": "parts_catalog",
    "partType": "general",
    "summary": "Can you identify a driveshaft or CV assembly?. A source-checked response and an explicit follow-up for the responsible team.",
    "content": "CUSTOMER / TEAM RESPONSE DRAFT\nWe can record the exact requested position, part code and any measurements documented by your installer, then compare the offered record.\n\nCHECK THE EXACT RECORD\nDo not invent dimensions, connector details, balance condition or interchange from photos. Ask the installer to verify the relevant configuration.\n\nNEXT ACTION AND HISTORY\nAttach the source information and flag each missing compatibility detail.\n\nUSAGE\nReplace bracketed details only with verified information from the actual product, order, written policy or customer conversation. This is internal guidance, not a promise about inventory, compatibility, a refund, warranty coverage or delivery. A draft has not been sent and a suggested action has not been performed.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-faq-starter-alternator",
    "title": "FAQ: What do you need for a starter or alternator?",
    "category": "parts_catalog",
    "partType": "general",
    "summary": "What do you need for a starter or alternator?. A source-checked response and an explicit follow-up for the responsible team.",
    "content": "CUSTOMER / TEAM RESPONSE DRAFT\nPlease send the original unit’s part number/label and the vehicle details. We will compare the exact offered component and any documented test record.\n\nCHECK THE EXACT RECORD\nVerify the required configuration and connections with the installer. Do not assume output, condition or fitment from the catalog category.\n\nNEXT ACTION AND HISTORY\nSave the matched identifier, recorded condition and evidence still required.\n\nUSAGE\nReplace bracketed details only with verified information from the actual product, order, written policy or customer conversation. This is internal guidance, not a promise about inventory, compatibility, a refund, warranty coverage or delivery. A draft has not been sent and a suggested action has not been performed.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-faq-ac-compressor",
    "title": "FAQ: Can you supply an A/C compressor?",
    "category": "parts_catalog",
    "partType": "general",
    "summary": "Can you supply an A/C compressor?. A source-checked response and an explicit follow-up for the responsible team.",
    "content": "CUSTOMER / TEAM RESPONSE DRAFT\nWe can look for the exact compressor identified by your installer and confirm the documented package and condition.\n\nCHECK THE EXACT RECORD\nAsk the qualified shop to verify part identity and vehicle-specific service requirements. Do not prescribe refrigerant handling, oil amounts or system repair steps from a sales template.\n\nNEXT ACTION AND HISTORY\nRecord the confirmed product and leave installation requirements to the qualified professional.\n\nUSAGE\nReplace bracketed details only with verified information from the actual product, order, written policy or customer conversation. This is internal guidance, not a promise about inventory, compatibility, a refund, warranty coverage or delivery. A draft has not been sent and a suggested action has not been performed.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-faq-cooling",
    "title": "FAQ: How do I choose a radiator, fan or cooling assembly?",
    "category": "parts_catalog",
    "partType": "general",
    "summary": "How do I choose a radiator, fan or cooling assembly?. A source-checked response and an explicit follow-up for the responsible team.",
    "content": "CUSTOMER / TEAM RESPONSE DRAFT\nPlease provide the exact component required and any identifier or configuration your mechanic has confirmed. We can check the offered product’s documented details.\n\nCHECK THE EXACT RECORD\nVerify relevant connector, mounting and vehicle configuration information. Do not diagnose overheating or prescribe a repair from the enquiry alone.\n\nNEXT ACTION AND HISTORY\nSave the part request and route unresolved diagnosis or fitment questions to the installer.\n\nUSAGE\nReplace bracketed details only with verified information from the actual product, order, written policy or customer conversation. This is internal guidance, not a promise about inventory, compatibility, a refund, warranty coverage or delivery. A draft has not been sent and a suggested action has not been performed.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-faq-turbo",
    "title": "FAQ: What information is needed for a turbocharger?",
    "category": "parts_catalog",
    "partType": "general",
    "summary": "What information is needed for a turbocharger?. A source-checked response and an explicit follow-up for the responsible team.",
    "content": "CUSTOMER / TEAM RESPONSE DRAFT\nPlease send the exact turbo or assembly identifier and your installer’s requirements. We can review the offered unit’s documented condition and included components.\n\nCHECK THE EXACT RECORD\nKeep actuator/accessory inclusions and test evidence explicit. Do not promise performance, tuning compatibility or resolution of an underlying engine problem.\n\nNEXT ACTION AND HISTORY\nRequest the mechanic’s compatibility review and retain the written offer.\n\nUSAGE\nReplace bracketed details only with verified information from the actual product, order, written policy or customer conversation. This is internal guidance, not a promise about inventory, compatibility, a refund, warranty coverage or delivery. A draft has not been sent and a suggested action has not been performed.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-faq-fuel-parts",
    "title": "FAQ: Can you match fuel injectors or a fuel pump?",
    "category": "parts_catalog",
    "partType": "general",
    "summary": "Can you match fuel injectors or a fuel pump?. A source-checked response and an explicit follow-up for the responsible team.",
    "content": "CUSTOMER / TEAM RESPONSE DRAFT\nPlease provide the exact component code and the installer’s confirmed requirement. We will compare the available product record and its documented condition.\n\nCHECK THE EXACT RECORD\nDo not invent calibration, coding, pressure ratings, emissions compatibility or testing results. Fuel-system work should use the applicable professional procedure.\n\nNEXT ACTION AND HISTORY\nRecord the precise requested unit and any specialist checks needed before purchase.\n\nUSAGE\nReplace bracketed details only with verified information from the actual product, order, written policy or customer conversation. This is internal guidance, not a promise about inventory, compatibility, a refund, warranty coverage or delivery. A draft has not been sent and a suggested action has not been performed.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-faq-ecu-modules",
    "title": "FAQ: Will a used ECU or electronic module work?",
    "category": "parts_catalog",
    "partType": "general",
    "summary": "Will a used ECU or electronic module work?. A source-checked response and an explicit follow-up for the responsible team.",
    "content": "CUSTOMER / TEAM RESPONSE DRAFT\nThe installer must verify the exact hardware, software and any programming or authorization requirements for the proposed module and vehicle.\n\nCHECK THE EXACT RECORD\nCollect the original and offered labels/part codes and a documented compatibility assessment. Do not promise plug-and-play operation or bypass security features.\n\nNEXT ACTION AND HISTORY\nKeep programming responsibilities and unconfirmed requirements in the written offer.\n\nUSAGE\nReplace bracketed details only with verified information from the actual product, order, written policy or customer conversation. This is internal guidance, not a promise about inventory, compatibility, a refund, warranty coverage or delivery. A draft has not been sent and a suggested action has not been performed.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-faq-sensors-harness",
    "title": "FAQ: How do I match a sensor or wiring harness?",
    "category": "parts_catalog",
    "partType": "general",
    "summary": "How do I match a sensor or wiring harness?. A source-checked response and an explicit follow-up for the responsible team.",
    "content": "CUSTOMER / TEAM RESPONSE DRAFT\nPlease share the exact part identifier and the location/function confirmed by your mechanic. We will use that information to check the offered record.\n\nCHECK THE EXACT RECORD\nDo not infer pinouts or wiring changes from appearance. Ask a qualified installer to verify vehicle-specific compatibility and safe procedures.\n\nNEXT ACTION AND HISTORY\nRecord the exact identified part and leave unverified specifications unknown.\n\nUSAGE\nReplace bracketed details only with verified information from the actual product, order, written policy or customer conversation. This is internal guidance, not a promise about inventory, compatibility, a refund, warranty coverage or delivery. A draft has not been sent and a suggested action has not been performed.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-faq-steering-suspension",
    "title": "FAQ: Can you help with steering or suspension parts?",
    "category": "parts_catalog",
    "partType": "general",
    "summary": "Can you help with steering or suspension parts?. A source-checked response and an explicit follow-up for the responsible team.",
    "content": "CUSTOMER / TEAM RESPONSE DRAFT\nWe can record the exact component, position and part requirement identified by your installer and review available documented offers.\n\nCHECK THE EXACT RECORD\nTreat condition and fitment as matters requiring professional verification. Do not provide improvised installation instructions or declare a vehicle safe to drive from a chat.\n\nNEXT ACTION AND HISTORY\nRefer safety or diagnostic questions to a qualified professional and retain the actual part evidence.\n\nUSAGE\nReplace bracketed details only with verified information from the actual product, order, written policy or customer conversation. This is internal guidance, not a promise about inventory, compatibility, a refund, warranty coverage or delivery. A draft has not been sent and a suggested action has not been performed.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-faq-safety-systems",
    "title": "FAQ: What about brakes, airbags, seatbelts or safety systems?",
    "category": "parts_catalog",
    "partType": "general",
    "summary": "What about brakes, airbags, seatbelts or safety systems?. A source-checked response and an explicit follow-up for the responsible team.",
    "content": "CUSTOMER / TEAM RESPONSE DRAFT\nThese enquiries require an authorized specialist review of the exact vehicle, component, condition and applicable requirements before any supply or installation commitment.\n\nCHECK THE EXACT RECORD\nDo not promise availability, reuse eligibility, compatibility or safety without documented review. Never suggest bypassing warnings, restraints or protective functions.\n\nNEXT ACTION AND HISTORY\nRoute the enquiry to the appropriate qualified reviewer and record the decision and sources.\n\nUSAGE\nReplace bracketed details only with verified information from the actual product, order, written policy or customer conversation. This is internal guidance, not a promise about inventory, compatibility, a refund, warranty coverage or delivery. A draft has not been sent and a suggested action has not been performed.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-faq-body-lighting",
    "title": "FAQ: How do I match body panels, lamps or mirrors?",
    "category": "parts_catalog",
    "partType": "general",
    "summary": "How do I match body panels, lamps or mirrors?. A source-checked response and an explicit follow-up for the responsible team.",
    "content": "CUSTOMER / TEAM RESPONSE DRAFT\nPlease provide the exact side, position and part identifier, plus any relevant options confirmed for the vehicle. We can compare the documented product and actual photos.\n\nCHECK THE EXACT RECORD\nVerify recorded connectors, options, condition and finish; do not guarantee color matching or absence of damage from a reference image.\n\nNEXT ACTION AND HISTORY\nSend the verified condition/inclusion description and note any remaining inspection request.\n\nUSAGE\nReplace bracketed details only with verified information from the actual product, order, written policy or customer conversation. This is internal guidance, not a promise about inventory, compatibility, a refund, warranty coverage or delivery. A draft has not been sent and a suggested action has not been performed.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-faq-glass-interior",
    "title": "FAQ: Can you source glass, seats or interior parts?",
    "category": "parts_catalog",
    "partType": "general",
    "summary": "Can you source glass, seats or interior parts?. A source-checked response and an explicit follow-up for the responsible team.",
    "content": "CUSTOMER / TEAM RESPONSE DRAFT\nPlease identify the precise item, position, part code and vehicle options where available. We will review an actual supplier offer before confirming availability.\n\nCHECK THE EXACT RECORD\nCheck documented condition, fitment, electronics and any safety-system relationship. Do not promise an exact finish, option or reusable safety component without review.\n\nNEXT ACTION AND HISTORY\nRecord the approved scope and unresolved questions before purchase.\n\nUSAGE\nReplace bracketed details only with verified information from the actual product, order, written policy or customer conversation. This is internal guidance, not a promise about inventory, compatibility, a refund, warranty coverage or delivery. A draft has not been sent and a suggested action has not been performed.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-faq-wheel-tire",
    "title": "FAQ: Can you confirm a wheel or tire fitment?",
    "category": "parts_catalog",
    "partType": "general",
    "summary": "Can you confirm a wheel or tire fitment?. A source-checked response and an explicit follow-up for the responsible team.",
    "content": "CUSTOMER / TEAM RESPONSE DRAFT\nA qualified specialist should verify the exact required specifications and the offered item’s documented condition for this vehicle.\n\nCHECK THE EXACT RECORD\nDo not invent dimensions, ratings, age, repair history or safe compatibility. Preserve actual labels, inspection records and specialist findings.\n\nNEXT ACTION AND HISTORY\nKeep the request pending until the precise product and applicable safety review are documented.\n\nUSAGE\nReplace bracketed details only with verified information from the actual product, order, written policy or customer conversation. This is internal guidance, not a promise about inventory, compatibility, a refund, warranty coverage or delivery. A draft has not been sent and a suggested action has not been performed.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-faq-hybrid-ev",
    "title": "FAQ: Can you advise on hybrid or electric vehicle parts?",
    "category": "parts_catalog",
    "partType": "general",
    "summary": "Can you advise on hybrid or electric vehicle parts?. A source-checked response and an explicit follow-up for the responsible team.",
    "content": "CUSTOMER / TEAM RESPONSE DRAFT\nWe can collect the exact part enquiry and route it to a specialist with the relevant vehicle and component information.\n\nCHECK THE EXACT RECORD\nDo not prescribe high-voltage work, bypass procedures, battery handling or unsupported compatibility. Availability and supply eligibility require an actual approved offer.\n\nNEXT ACTION AND HISTORY\nRecord the specialist handoff and verified product information only.\n\nUSAGE\nReplace bracketed details only with verified information from the actual product, order, written policy or customer conversation. This is internal guidance, not a promise about inventory, compatibility, a refund, warranty coverage or delivery. A draft has not been sent and a suggested action has not been performed.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-faq-recall-check",
    "title": "FAQ: Has this vehicle or part been checked for recalls?",
    "category": "workshop_guidance",
    "partType": "general",
    "summary": "Has this vehicle or part been checked for recalls?. A source-checked response and an explicit follow-up for the responsible team.",
    "content": "CUSTOMER / TEAM RESPONSE DRAFT\nWe can record the exact official recall check supplied by the responsible reviewer, including its identifiers and date. Without a completed check, the result is unknown.\n\nCHECK THE EXACT RECORD\nUse relevant official manufacturer or government information. Do not describe the vehicle or part as recall-free based on an unrelated or old search.\n\nNEXT ACTION AND HISTORY\nKeep the source, checked time, result and required next action linked to the enquiry.\n\nUSAGE\nReplace bracketed details only with verified information from the actual product, order, written policy or customer conversation. This is internal guidance, not a promise about inventory, compatibility, a refund, warranty coverage or delivery. A draft has not been sent and a suggested action has not been performed.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-faq-account-history",
    "title": "FAQ: Where can I see my orders and previous messages?",
    "category": "customer_history",
    "partType": "general",
    "summary": "Where can I see my orders and previous messages?. A source-checked response and an explicit follow-up for the responsible team.",
    "content": "CUSTOMER / TEAM RESPONSE DRAFT\nUse the customer access route actually enabled for your account. An authorized team member can help locate your exact order and the available recorded conversation.\n\nCHECK THE EXACT RECORD\nVerify customer identity and account authorization. Do not expose another customer’s records or claim that an unconnected phone/email platform has synchronized history.\n\nNEXT ACTION AND HISTORY\nLink the correct contact and order and record any missing integration or access issue.\n\nUSAGE\nReplace bracketed details only with verified information from the actual product, order, written policy or customer conversation. This is internal guidance, not a promise about inventory, compatibility, a refund, warranty coverage or delivery. A draft has not been sent and a suggested action has not been performed.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-faq-human-agent",
    "title": "FAQ: Can I speak to a person or a manager?",
    "category": "customer_support",
    "partType": "general",
    "summary": "Can I speak to a person or a manager?. A source-checked response and an explicit follow-up for the responsible team.",
    "content": "CUSTOMER / TEAM RESPONSE DRAFT\nYes, we can route your request through the available support process. I will record the reason and the actual assigned person or queue, and make clear if a response time is unconfirmed.\n\nCHECK THE EXACT RECORD\nCheck working availability, permissions and the real assignment result. Do not claim a manager is on the call or a callback is scheduled unless it is recorded.\n\nNEXT ACTION AND HISTORY\nCreate the handoff task with the exact record, due time when agreed, and the customer’s preferred contact method.\n\nUSAGE\nReplace bracketed details only with verified information from the actual product, order, written policy or customer conversation. This is internal guidance, not a promise about inventory, compatibility, a refund, warranty coverage or delivery. A draft has not been sent and a suggested action has not been performed.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-rebuttal-cheaper-elsewhere",
    "title": "Rebuttal: “Another seller is cheaper”",
    "category": "sales_objections",
    "partType": "general",
    "summary": "“Another seller is cheaper”. A source-checked response and an explicit follow-up for the responsible team.",
    "content": "CUSTOMER / TEAM RESPONSE DRAFT\nThat is a reasonable comparison to make. If you share the written offer, we can compare the exact part, documented condition, inclusions and total charges so you can choose with clear information.\n\nCHECK THE EXACT RECORD\nDo not invent competitor quality problems. Compare like-for-like written facts and seek any discount through the authorized pricing process.\n\nNEXT ACTION AND HISTORY\nRecord the customer’s priority, verified differences and the approved follow-up.\n\nUSAGE\nReplace bracketed details only with verified information from the actual product, order, written policy or customer conversation. This is internal guidance, not a promise about inventory, compatibility, a refund, warranty coverage or delivery. A draft has not been sent and a suggested action has not been performed.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-rebuttal-budget",
    "title": "Rebuttal: “It is beyond my budget”",
    "category": "sales_objections",
    "partType": "general",
    "summary": "“It is beyond my budget”. A source-checked response and an explicit follow-up for the responsible team.",
    "content": "CUSTOMER / TEAM RESPONSE DRAFT\nWhat total budget and confirmed part requirement are you working with? I can check whether an approved alternative or revised quote is available, without changing the required compatibility.\n\nCHECK THE EXACT RECORD\nDo not pressure a customer into unaffordable spending or invent financing. Any alternative requires its own verified fitment, condition and total-price review.\n\nNEXT ACTION AND HISTORY\nSave the stated budget and actual options offered, including no suitable option if that is the result.\n\nUSAGE\nReplace bracketed details only with verified information from the actual product, order, written policy or customer conversation. This is internal guidance, not a promise about inventory, compatibility, a refund, warranty coverage or delivery. A draft has not been sent and a suggested action has not been performed.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-rebuttal-think-about-it",
    "title": "Rebuttal: “I need time to think”",
    "category": "sales_objections",
    "partType": "general",
    "summary": "“I need time to think”. A source-checked response and an explicit follow-up for the responsible team.",
    "content": "CUSTOMER / TEAM RESPONSE DRAFT\nOf course. Which question would help you decide—compatibility, condition, total price or the written terms? I can summarize the confirmed information for you to review.\n\nCHECK THE EXACT RECORD\nRespect the decision. Do not manufacture urgency, a competing buyer or an expiring offer. Use only documented quote validity.\n\nNEXT ACTION AND HISTORY\nAsk whether a follow-up is wanted and record the agreed channel/time or no-follow-up preference.\n\nUSAGE\nReplace bracketed details only with verified information from the actual product, order, written policy or customer conversation. This is internal guidance, not a promise about inventory, compatibility, a refund, warranty coverage or delivery. A draft has not been sent and a suggested action has not been performed.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-rebuttal-ask-mechanic",
    "title": "Rebuttal: “I need to ask my mechanic”",
    "category": "sales_objections",
    "partType": "general",
    "summary": "“I need to ask my mechanic”. A source-checked response and an explicit follow-up for the responsible team.",
    "content": "CUSTOMER / TEAM RESPONSE DRAFT\nThat makes sense. I can prepare the exact product identifier, documented condition, inclusions and unresolved fitment questions for your mechanic.\n\nCHECK THE EXACT RECORD\nDo not replace the installer’s review with a sales assurance. Keep any labor, programming or installation questions separate from the part price.\n\nNEXT ACTION AND HISTORY\nRecord what the mechanic needs and wait for the actual documented answer.\n\nUSAGE\nReplace bracketed details only with verified information from the actual product, order, written policy or customer conversation. This is internal guidance, not a promise about inventory, compatibility, a refund, warranty coverage or delivery. A draft has not been sent and a suggested action has not been performed.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-rebuttal-no-used-parts",
    "title": "Rebuttal: “I do not trust used parts”",
    "category": "sales_objections",
    "partType": "general",
    "summary": "“I do not trust used parts”. A source-checked response and an explicit follow-up for the responsible team.",
    "content": "CUSTOMER / TEAM RESPONSE DRAFT\nIt is sensible to ask about the exact unit. We can review its recorded condition, available test evidence, actual photos and written terms, and be clear about what is unknown.\n\nCHECK THE EXACT RECORD\nDo not promise new-part performance or a future lifespan. Do not describe all used parts as equivalent or dismiss the customer’s concern.\n\nNEXT ACTION AND HISTORY\nProvide the evidence requested and let the customer decide whether it meets their needs.\n\nUSAGE\nReplace bracketed details only with verified information from the actual product, order, written policy or customer conversation. This is internal guidance, not a promise about inventory, compatibility, a refund, warranty coverage or delivery. A draft has not been sent and a suggested action has not been performed.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-rebuttal-high-mileage",
    "title": "Rebuttal: “The mileage is too high”",
    "category": "sales_objections",
    "partType": "engine",
    "summary": "“The mileage is too high”. A source-checked response and an explicit follow-up for the responsible team.",
    "content": "CUSTOMER / TEAM RESPONSE DRAFT\nI understand that mileage matters to you. Let us review the source of this unit’s recorded mileage and condition, and check whether another verified offer meets your requirement.\n\nCHECK THE EXACT RECORD\nDo not alter, minimize or infer mileage. A lower recorded number alone does not establish a guaranteed lifespan or a better overall outcome.\n\nNEXT ACTION AND HISTORY\nRecord the requested limit and the documented alternatives, with no match if none exists.\n\nUSAGE\nReplace bracketed details only with verified information from the actual product, order, written policy or customer conversation. This is internal guidance, not a promise about inventory, compatibility, a refund, warranty coverage or delivery. A draft has not been sent and a suggested action has not been performed.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-rebuttal-unknown-history",
    "title": "Rebuttal: “You cannot show its full history”",
    "category": "sales_objections",
    "partType": "general",
    "summary": "“You cannot show its full history”. A source-checked response and an explicit follow-up for the responsible team.",
    "content": "CUSTOMER / TEAM RESPONSE DRAFT\nYou are right to distinguish what is known from what is missing. I can show the records actually available and identify the questions we still need the supplier to answer.\n\nCHECK THE EXACT RECORD\nNever invent donor ownership, maintenance, accident, testing or rebuild history. Keep supplied statements attributed to their source.\n\nNEXT ACTION AND HISTORY\nRequest the specific missing records and leave the offer conditional where appropriate.\n\nUSAGE\nReplace bracketed details only with verified information from the actual product, order, written policy or customer conversation. This is internal guidance, not a promise about inventory, compatibility, a refund, warranty coverage or delivery. A draft has not been sent and a suggested action has not been performed.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-rebuttal-stock-photo",
    "title": "Rebuttal: “That is only a stock photo”",
    "category": "sales_objections",
    "partType": "general",
    "summary": "“That is only a stock photo”. A source-checked response and an explicit follow-up for the responsible team.",
    "content": "CUSTOMER / TEAM RESPONSE DRAFT\nIf the image is illustrative, I will label it that way. I can request photos of the exact unit so you can review its recorded condition before deciding.\n\nCHECK THE EXACT RECORD\nVerify image provenance and identifiers. Do not crop away evidence of damage or represent generated imagery as a real inspection.\n\nNEXT ACTION AND HISTORY\nAttach actual photos when received and record anything still unavailable.\n\nUSAGE\nReplace bracketed details only with verified information from the actual product, order, written policy or customer conversation. This is internal guidance, not a promise about inventory, compatibility, a refund, warranty coverage or delivery. A draft has not been sent and a suggested action has not been performed.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-rebuttal-fitment-guarantee",
    "title": "Rebuttal: “Guarantee it will fit before I give details”",
    "category": "sales_objections",
    "partType": "general",
    "summary": "“Guarantee it will fit before I give details”. A source-checked response and an explicit follow-up for the responsible team.",
    "content": "CUSTOMER / TEAM RESPONSE DRAFT\nI want to avoid sending you an unsuitable unit. We need the relevant vehicle and part identifiers to complete a documented compatibility review before making a specific commitment.\n\nCHECK THE EXACT RECORD\nDo not infer compatibility from a broad model/year label or pressure the customer to skip the installer’s check.\n\nNEXT ACTION AND HISTORY\nRequest the smallest necessary missing details and keep fitment unconfirmed.\n\nUSAGE\nReplace bracketed details only with verified information from the actual product, order, written policy or customer conversation. This is internal guidance, not a promise about inventory, compatibility, a refund, warranty coverage or delivery. A draft has not been sent and a suggested action has not been performed.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-rebuttal-mechanic-disagrees",
    "title": "Rebuttal: “My mechanic says this is the wrong part”",
    "category": "sales_objections",
    "partType": "general",
    "summary": "“My mechanic says this is the wrong part”. A source-checked response and an explicit follow-up for the responsible team.",
    "content": "CUSTOMER / TEAM RESPONSE DRAFT\nPlease share the exact mismatch your mechanic identified. We will compare that evidence with the offered part rather than ask you to accept an unverified match.\n\nCHECK THE EXACT RECORD\nPreserve both identifiers and the mechanic’s explanation. Do not argue from a similar photo or make an unsupported compatibility claim.\n\nNEXT ACTION AND HISTORY\nPause the recommendation, assign specialist review and record the actual resolution.\n\nUSAGE\nReplace bracketed details only with verified information from the actual product, order, written policy or customer conversation. This is internal guidance, not a promise about inventory, compatibility, a refund, warranty coverage or delivery. A draft has not been sent and a suggested action has not been performed.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-rebuttal-not-diagnosed",
    "title": "Rebuttal: “Just send an engine; I do not need a diagnosis”",
    "category": "sales_objections",
    "partType": "engine",
    "summary": "“Just send an engine; I do not need a diagnosis”. A source-checked response and an explicit follow-up for the responsible team.",
    "content": "CUSTOMER / TEAM RESPONSE DRAFT\nWe can record the parts request, but a qualified mechanic should confirm the failed component and the exact replacement requirement. A sale alone cannot establish the cause of the problem.\n\nCHECK THE EXACT RECORD\nDo not diagnose from one symptom, promise a replacement will cure it, or invent test results.\n\nNEXT ACTION AND HISTORY\nOffer the mechanic handoff checklist and keep the customer’s confirmed requirement distinct from assumptions.\n\nUSAGE\nReplace bracketed details only with verified information from the actual product, order, written policy or customer conversation. This is internal guidance, not a promise about inventory, compatibility, a refund, warranty coverage or delivery. A draft has not been sent and a suggested action has not been performed.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-rebuttal-warranty-length",
    "title": "Rebuttal: “The warranty is too short”",
    "category": "sales_objections",
    "partType": "general",
    "summary": "“The warranty is too short”. A source-checked response and an explicit follow-up for the responsible team.",
    "content": "CUSTOMER / TEAM RESPONSE DRAFT\nLet us review the exact written coverage and your concern. I can ask whether an approved alternative is available, but I cannot extend or change the terms without authorization.\n\nCHECK THE EXACT RECORD\nCompare the full documented coverage, exclusions and claim process. Do not invent longer coverage, sell an unavailable extension or dismiss another written offer.\n\nNEXT ACTION AND HISTORY\nRecord the requested change and the authorized answer.\n\nUSAGE\nReplace bracketed details only with verified information from the actual product, order, written policy or customer conversation. This is internal guidance, not a promise about inventory, compatibility, a refund, warranty coverage or delivery. A draft has not been sent and a suggested action has not been performed.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-rebuttal-free-labor",
    "title": "Rebuttal: “You must pay all installation costs”",
    "category": "sales_objections",
    "partType": "general",
    "summary": "“You must pay all installation costs”. A source-checked response and an explicit follow-up for the responsible team.",
    "content": "CUSTOMER / TEAM RESPONSE DRAFT\nI understand why those costs matter. We need to review the terms tied to your order and the actual case evidence before confirming which expenses, if any, are approved.\n\nCHECK THE EXACT RECORD\nDo not promise or deny coverage from a generic script. Keep each claimed cost and evidence item separate.\n\nNEXT ACTION AND HISTORY\nRoute the request to the authorized reviewer and record the decision with its basis.\n\nUSAGE\nReplace bracketed details only with verified information from the actual product, order, written policy or customer conversation. This is internal guidance, not a promise about inventory, compatibility, a refund, warranty coverage or delivery. A draft has not been sent and a suggested action has not been performed.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-rebuttal-free-freight",
    "title": "Rebuttal: “Shipping should be free”",
    "category": "sales_objections",
    "partType": "general",
    "summary": "“Shipping should be free”. A source-checked response and an explicit follow-up for the responsible team.",
    "content": "CUSTOMER / TEAM RESPONSE DRAFT\nI can explain the shipping services and charges in the actual quote and ask whether an approved alternative is available for your location.\n\nCHECK THE EXACT RECORD\nDo not invent a promotion, hide a required fee or remove a necessary delivery service merely to lower the displayed total.\n\nNEXT ACTION AND HISTORY\nProvide the authorized total and any genuine alternative for the customer to compare.\n\nUSAGE\nReplace bracketed details only with verified information from the actual product, order, written policy or customer conversation. This is internal guidance, not a promise about inventory, compatibility, a refund, warranty coverage or delivery. A draft has not been sent and a suggested action has not been performed.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-rebuttal-need-today",
    "title": "Rebuttal: “I need it today”",
    "category": "sales_objections",
    "partType": "general",
    "summary": "“I need it today”. A source-checked response and an explicit follow-up for the responsible team.",
    "content": "CUSTOMER / TEAM RESPONSE DRAFT\nI understand the urgency. We can check real stock, collection or carrier options, but I will only confirm a timing commitment that the responsible team has actually approved.\n\nCHECK THE EXACT RECORD\nDo not promise same-day delivery from a catalog listing or label creation. Verify location, release, carrier cutoff and the documented offer.\n\nNEXT ACTION AND HISTORY\nRecord the confirmed option or explain honestly that the requested timing is unavailable.\n\nUSAGE\nReplace bracketed details only with verified information from the actual product, order, written policy or customer conversation. This is internal guidance, not a promise about inventory, compatibility, a refund, warranty coverage or delivery. A draft has not been sent and a suggested action has not been performed.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-rebuttal-repair-downtime",
    "title": "Rebuttal: “My vehicle is down and every day costs money”",
    "category": "sales_objections",
    "partType": "general",
    "summary": "“My vehicle is down and every day costs money”. A source-checked response and an explicit follow-up for the responsible team.",
    "content": "CUSTOMER / TEAM RESPONSE DRAFT\nI understand the disruption. I can separate what is confirmed now from the next unresolved step and make sure the responsible owner has a clear follow-up task.\n\nCHECK THE EXACT RECORD\nAvoid unsupported compensation, arrival promises or repair guarantees. Use the exact order and actual shipment evidence.\n\nNEXT ACTION AND HISTORY\nRecord the customer’s stated impact factually and route any compensation request for authorized review.\n\nUSAGE\nReplace bracketed details only with verified information from the actual product, order, written policy or customer conversation. This is internal guidance, not a promise about inventory, compatibility, a refund, warranty coverage or delivery. A draft has not been sent and a suggested action has not been performed.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-rebuttal-no-response",
    "title": "Rebuttal: “Nobody has called me back”",
    "category": "sales_objections",
    "partType": "general",
    "summary": "“Nobody has called me back”. A source-checked response and an explicit follow-up for the responsible team.",
    "content": "CUSTOMER / TEAM RESPONSE DRAFT\nI am sorry you have had to follow up. Let us review the recorded contact attempts and agree on the next available contact step with a named owner.\n\nCHECK THE EXACT RECORD\nDo not invent prior calls or claim the customer missed one without evidence. Distinguish attempted, connected, voicemail and callback-requested outcomes.\n\nNEXT ACTION AND HISTORY\nCreate the actual follow-up assignment and update the shared history.\n\nUSAGE\nReplace bracketed details only with verified information from the actual product, order, written policy or customer conversation. This is internal guidance, not a promise about inventory, compatibility, a refund, warranty coverage or delivery. A draft has not been sent and a suggested action has not been performed.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-rebuttal-repeat-story",
    "title": "Rebuttal: “I have already explained this to another agent”",
    "category": "sales_objections",
    "partType": "general",
    "summary": "“I have already explained this to another agent”. A source-checked response and an explicit follow-up for the responsible team.",
    "content": "CUSTOMER / TEAM RESPONSE DRAFT\nI will review the history available on your exact record so you do not have to repeat what is already documented. I will ask only for the information still missing.\n\nCHECK THE EXACT RECORD\nVerify contact/order linkage before using notes. Do not imply access to an unconnected call recording or another customer’s conversation.\n\nNEXT ACTION AND HISTORY\nSummarize the confirmed issue, previous actions and next owner in the handoff.\n\nUSAGE\nReplace bracketed details only with verified information from the actual product, order, written policy or customer conversation. This is internal guidance, not a promise about inventory, compatibility, a refund, warranty coverage or delivery. A draft has not been sent and a suggested action has not been performed.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-rebuttal-angry-wrong-part",
    "title": "Rebuttal: “You sent me the wrong part”",
    "category": "sales_objections",
    "partType": "general",
    "summary": "“You sent me the wrong part”. A source-checked response and an explicit follow-up for the responsible team.",
    "content": "CUSTOMER / TEAM RESPONSE DRAFT\nI understand the concern. Please provide the delivered identifier and order reference so we can compare the actual unit with the written order and review the next step.\n\nCHECK THE EXACT RECORD\nKeep the tone calm. Do not assign blame, invent a return authorization or encourage installation of an unverified unit.\n\nNEXT ACTION AND HISTORY\nOpen the documented case, attach evidence and assign an authorized reviewer.\n\nUSAGE\nReplace bracketed details only with verified information from the actual product, order, written policy or customer conversation. This is internal guidance, not a promise about inventory, compatibility, a refund, warranty coverage or delivery. A draft has not been sent and a suggested action has not been performed.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-rebuttal-damage",
    "title": "Rebuttal: “The part arrived damaged”",
    "category": "sales_objections",
    "partType": "general",
    "summary": "“The part arrived damaged”. A source-checked response and an explicit follow-up for the responsible team.",
    "content": "CUSTOMER / TEAM RESPONSE DRAFT\nI am sorry to hear that. We can document what arrived and review the shipment and order evidence so the right team can determine the next action.\n\nCHECK THE EXACT RECORD\nCollect relevant photos, package/part identifiers, arrival time and available carrier documentation. Do not decide liability or a refund amount from the message alone.\n\nNEXT ACTION AND HISTORY\nRecord the concern and provide only the approved handling or return instructions.\n\nUSAGE\nReplace bracketed details only with verified information from the actual product, order, written policy or customer conversation. This is internal guidance, not a promise about inventory, compatibility, a refund, warranty coverage or delivery. A draft has not been sent and a suggested action has not been performed.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-rebuttal-failed-after-install",
    "title": "Rebuttal: “It failed after installation”",
    "category": "sales_objections",
    "partType": "general",
    "summary": "“It failed after installation”. A source-checked response and an explicit follow-up for the responsible team.",
    "content": "CUSTOMER / TEAM RESPONSE DRAFT\nLet us capture the issue and the installer’s findings, then review the order terms and evidence. We should not decide the cause or claim outcome before that review.\n\nCHECK THE EXACT RECORD\nKeep symptoms, diagnosis, tests and attributed opinions separate. Do not blame the installer or promise immediate replacement without authorization.\n\nNEXT ACTION AND HISTORY\nAssign the case with the missing evidence and report its actual recorded status.\n\nUSAGE\nReplace bracketed details only with verified information from the actual product, order, written policy or customer conversation. This is internal guidance, not a promise about inventory, compatibility, a refund, warranty coverage or delivery. A draft has not been sent and a suggested action has not been performed.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-rebuttal-refund-now",
    "title": "Rebuttal: “Refund me now”",
    "category": "sales_objections",
    "partType": "general",
    "summary": "“Refund me now”. A source-checked response and an explicit follow-up for the responsible team.",
    "content": "CUSTOMER / TEAM RESPONSE DRAFT\nI can record the request and show its current status. The authorized team must confirm the eligible amount and execute any approved payment action; I will report the actual result.\n\nCHECK THE EXACT RECORD\nVerify the order, applicable terms, case evidence and payment references. Do not mark funds returned when only a request or approval exists.\n\nNEXT ACTION AND HISTORY\nCreate or update the exact refund case and assign the next finance action.\n\nUSAGE\nReplace bracketed details only with verified information from the actual product, order, written policy or customer conversation. This is internal guidance, not a promise about inventory, compatibility, a refund, warranty coverage or delivery. A draft has not been sent and a suggested action has not been performed.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-rebuttal-chargeback",
    "title": "Rebuttal: “I will dispute this payment”",
    "category": "sales_objections",
    "partType": "general",
    "summary": "“I will dispute this payment”. A source-checked response and an explicit follow-up for the responsible team.",
    "content": "CUSTOMER / TEAM RESPONSE DRAFT\nI understand you want the issue resolved. We can document your concern, review the order evidence and explain the support options actually available to you.\n\nCHECK THE EXACT RECORD\nDo not threaten, obstruct the customer’s choices, invent legal consequences or make unsupported statements about a bank decision. Preserve relevant documents and communication.\n\nNEXT ACTION AND HISTORY\nRoute the case to the authorized dispute team and record the exact timeline and response.\n\nUSAGE\nReplace bracketed details only with verified information from the actual product, order, written policy or customer conversation. This is internal guidance, not a promise about inventory, compatibility, a refund, warranty coverage or delivery. A draft has not been sent and a suggested action has not been performed.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-rebuttal-negative-review",
    "title": "Rebuttal: “I will leave a bad review”",
    "category": "sales_objections",
    "partType": "general",
    "summary": "“I will leave a bad review”. A source-checked response and an explicit follow-up for the responsible team.",
    "content": "CUSTOMER / TEAM RESPONSE DRAFT\nYour feedback is your choice. I would like to understand the unresolved issue and help the responsible team review the actual order and next action.\n\nCHECK THE EXACT RECORD\nDo not require removal of criticism in exchange for support, fabricate reviews, offer unapproved incentives or disclose private customer information publicly.\n\nNEXT ACTION AND HISTORY\nRecord the complaint and prepare a factual private follow-up or approved public response.\n\nUSAGE\nReplace bracketed details only with verified information from the actual product, order, written policy or customer conversation. This is internal guidance, not a promise about inventory, compatibility, a refund, warranty coverage or delivery. A draft has not been sent and a suggested action has not been performed.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-rebuttal-manager",
    "title": "Rebuttal: “I want a manager now”",
    "category": "sales_objections",
    "partType": "general",
    "summary": "“I want a manager now”. A source-checked response and an explicit follow-up for the responsible team.",
    "content": "CUSTOMER / TEAM RESPONSE DRAFT\nI can route the issue to the appropriate manager or queue and include the history so the reviewer has the facts. I will tell you what assignment is actually confirmed.\n\nCHECK THE EXACT RECORD\nCheck availability and the real escalation route. Do not claim a manager is online, reviewing the case or calling immediately without evidence.\n\nNEXT ACTION AND HISTORY\nCreate the escalation with its exact case reference and current owner.\n\nUSAGE\nReplace bracketed details only with verified information from the actual product, order, written policy or customer conversation. This is internal guidance, not a promise about inventory, compatibility, a refund, warranty coverage or delivery. A draft has not been sent and a suggested action has not been performed.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-rebuttal-off-platform-pay",
    "title": "Rebuttal: “Can I pay your personal account instead?”",
    "category": "sales_objections",
    "partType": "general",
    "summary": "“Can I pay your personal account instead?”. A source-checked response and an explicit follow-up for the responsible team.",
    "content": "CUSTOMER / TEAM RESPONSE DRAFT\nPlease use the company’s approved payment route for this order. That keeps the payment connected to the order and available to the authorized team for support.\n\nCHECK THE EXACT RECORD\nDo not provide personal account details, unverified payment destinations or collect payment secrets in chat.\n\nNEXT ACTION AND HISTORY\nDirect the customer to the current approved checkout and log any payment-channel issue.\n\nUSAGE\nReplace bracketed details only with verified information from the actual product, order, written policy or customer conversation. This is internal guidance, not a promise about inventory, compatibility, a refund, warranty coverage or delivery. A draft has not been sent and a suggested action has not been performed.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-rebuttal-ignore-checks",
    "title": "Rebuttal: “Skip the checks and process it”",
    "category": "sales_objections",
    "partType": "general",
    "summary": "“Skip the checks and process it”. A source-checked response and an explicit follow-up for the responsible team.",
    "content": "CUSTOMER / TEAM RESPONSE DRAFT\nI can help move the request forward, but the required identity, fitment, pricing and authorization steps need accurate information before we can confirm the transaction.\n\nCHECK THE EXACT RECORD\nDo not bypass role permissions, required approvals or known conflicting product evidence because of urgency or a sales target.\n\nNEXT ACTION AND HISTORY\nIdentify the exact missing step and assign the person who can resolve it.\n\nUSAGE\nReplace bracketed details only with verified information from the actual product, order, written policy or customer conversation. This is internal guidance, not a promise about inventory, compatibility, a refund, warranty coverage or delivery. A draft has not been sent and a suggested action has not been performed.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-rebuttal-other-brand",
    "title": "Rebuttal: “A similar brand or model should be good enough”",
    "category": "sales_objections",
    "partType": "general",
    "summary": "“A similar brand or model should be good enough”. A source-checked response and an explicit follow-up for the responsible team.",
    "content": "CUSTOMER / TEAM RESPONSE DRAFT\nA similar name or appearance is useful for searching, but the actual compatibility decision needs the exact part and vehicle evidence.\n\nCHECK THE EXACT RECORD\nDo not treat a related model, brand family, engine size or transmission description as proof of interchange.\n\nNEXT ACTION AND HISTORY\nAsk the qualified reviewer to verify the proposed alternative before it is offered as compatible.\n\nUSAGE\nReplace bracketed details only with verified information from the actual product, order, written policy or customer conversation. This is internal guidance, not a promise about inventory, compatibility, a refund, warranty coverage or delivery. A draft has not been sent and a suggested action has not been performed.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-rebuttal-price-changed",
    "title": "Rebuttal: “You gave me a different price before”",
    "category": "sales_objections",
    "partType": "general",
    "summary": "“You gave me a different price before”. A source-checked response and an explicit follow-up for the responsible team.",
    "content": "CUSTOMER / TEAM RESPONSE DRAFT\nLet us open the earlier quote and compare it with the current offer. I can explain recorded changes and request a review of any inconsistency.\n\nCHECK THE EXACT RECORD\nPreserve the earlier quote version. Do not deny a documented promise, invent an expiry or silently substitute a different product or charge.\n\nNEXT ACTION AND HISTORY\nRecord the discrepancy, reviewer’s decision and final written offer.\n\nUSAGE\nReplace bracketed details only with verified information from the actual product, order, written policy or customer conversation. This is internal guidance, not a promise about inventory, compatibility, a refund, warranty coverage or delivery. A draft has not been sent and a suggested action has not been performed.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-rebuttal-do-not-contact",
    "title": "Rebuttal: “Stop calling or messaging me”",
    "category": "sales_objections",
    "partType": "general",
    "summary": "“Stop calling or messaging me”. A source-checked response and an explicit follow-up for the responsible team.",
    "content": "CUSTOMER / TEAM RESPONSE DRAFT\nUnderstood. We will record your contact preference and route any required account or order communication through the applicable approved process.\n\nCHECK THE EXACT RECORD\nDo not continue a promotional pitch, ask repeatedly for a reason or treat a sales task as permission to ignore the preference. Check the actual contact controls available.\n\nNEXT ACTION AND HISTORY\nSave the preference, stop the affected promotional follow-up and escalate any integration that cannot enforce it.\n\nUSAGE\nReplace bracketed details only with verified information from the actual product, order, written policy or customer conversation. This is internal guidance, not a promise about inventory, compatibility, a refund, warranty coverage or delivery. A draft has not been sent and a suggested action has not been performed.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-history-call-outcomes",
    "title": "History: Record every actual call outcome",
    "category": "customer_history",
    "partType": "general",
    "summary": "Record every actual call outcome. A source-checked response and an explicit follow-up for the responsible team.",
    "content": "CUSTOMER / TEAM RESPONSE DRAFT\nRecord the real contact attempt, who made it, the time, the linked lead/order and the actual outcome: attempted, connected, voicemail, requested callback or unable to reach.\n\nCHECK THE EXACT RECORD\nA call button click is not a connected call. Use the real provider event where connected and label manual notes as manual. Do not invent a recording or transcript.\n\nNEXT ACTION AND HISTORY\nStore the agreed next action and contact preference without copying payment credentials.\n\nUSAGE\nReplace bracketed details only with verified information from the actual product, order, written policy or customer conversation. This is internal guidance, not a promise about inventory, compatibility, a refund, warranty coverage or delivery. A draft has not been sent and a suggested action has not been performed.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-history-provider-sync",
    "title": "History: Keep JustCall and email sync history verifiable",
    "category": "customer_history",
    "partType": "general",
    "summary": "Keep JustCall and email sync history verifiable. A source-checked response and an explicit follow-up for the responsible team.",
    "content": "CUSTOMER / TEAM RESPONSE DRAFT\nShow the provider event identifier, event time, last successful sync and any retry/error state for data that actually arrived.\n\nCHECK THE EXACT RECORD\nDo not call an integration connected because credentials fields exist. Match contacts carefully and keep ambiguous phone/email identities for review.\n\nNEXT ACTION AND HISTORY\nLink the verified event to the exact record and keep an unmatched queue with its owner.\n\nUSAGE\nReplace bracketed details only with verified information from the actual product, order, written policy or customer conversation. This is internal guidance, not a promise about inventory, compatibility, a refund, warranty coverage or delivery. A draft has not been sent and a suggested action has not been performed.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-history-manual-vs-provider",
    "title": "History: Separate manual notes from provider evidence",
    "category": "customer_history",
    "partType": "general",
    "summary": "Separate manual notes from provider evidence. A source-checked response and an explicit follow-up for the responsible team.",
    "content": "CUSTOMER / TEAM RESPONSE DRAFT\nLabel an agent’s note as a manual report and a verified provider event as provider evidence. Both can be useful, but they should not be presented as the same source.\n\nCHECK THE EXACT RECORD\nRetain author, timestamp, reference and corrections. A note saying a message was sent is not a delivery receipt.\n\nNEXT ACTION AND HISTORY\nUse the appropriate actual status and flag conflicts for review.\n\nUSAGE\nReplace bracketed details only with verified information from the actual product, order, written policy or customer conversation. This is internal guidance, not a promise about inventory, compatibility, a refund, warranty coverage or delivery. A draft has not been sent and a suggested action has not been performed.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-history-status-change",
    "title": "History: Distinguish opening a record from changing its status",
    "category": "customer_history",
    "partType": "general",
    "summary": "Distinguish opening a record from changing its status. A source-checked response and an explicit follow-up for the responsible team.",
    "content": "CUSTOMER / TEAM RESPONSE DRAFT\nAn opened record, an edited draft, a saved status change and a confirmed customer outcome are separate events. Report each with its actor, time and exact reference.\n\nCHECK THE EXACT RECORD\nNever mark a lead confirmed because an agent viewed it. A lost acknowledgment or blocked save remains unconfirmed until the saved result is verified.\n\nNEXT ACTION AND HISTORY\nKeep before/after values and the server acknowledgment in the operational history.\n\nUSAGE\nReplace bracketed details only with verified information from the actual product, order, written policy or customer conversation. This is internal guidance, not a promise about inventory, compatibility, a refund, warranty coverage or delivery. A draft has not been sent and a suggested action has not been performed.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-history-agent-handoff",
    "title": "History: Hand off a lead, order or complaint",
    "category": "customer_history",
    "partType": "general",
    "summary": "Hand off a lead, order or complaint. A source-checked response and an explicit follow-up for the responsible team.",
    "content": "CUSTOMER / TEAM RESPONSE DRAFT\nSummarize the customer’s stated request, verified facts, pending questions, last actual communication and next responsible person.\n\nCHECK THE EXACT RECORD\nPreserve sales agent, invoice author, handler and buyer as separate responsibilities. Verify the recipient’s role and access before assigning work.\n\nNEXT ACTION AND HISTORY\nRecord the accepted assignment and due time; do not infer availability from an old screen-open event.\n\nUSAGE\nReplace bracketed details only with verified information from the actual product, order, written policy or customer conversation. This is internal guidance, not a promise about inventory, compatibility, a refund, warranty coverage or delivery. A draft has not been sent and a suggested action has not been performed.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-history-callback",
    "title": "History: Preserve callback and follow-up commitments",
    "category": "customer_history",
    "partType": "general",
    "summary": "Preserve callback and follow-up commitments. A source-checked response and an explicit follow-up for the responsible team.",
    "content": "CUSTOMER / TEAM RESPONSE DRAFT\nRecord the agreed date/time with its timezone, preferred channel, reason and assigned user. A suggested follow-up becomes real work only when the task is saved.\n\nCHECK THE EXACT RECORD\nDo not invent a customer agreement, assume a timezone or mark a callback complete because a reminder fired.\n\nNEXT ACTION AND HISTORY\nSave the actual outcome after the attempt and retain overdue or unable-to-complete states.\n\nUSAGE\nReplace bracketed details only with verified information from the actual product, order, written policy or customer conversation. This is internal guidance, not a promise about inventory, compatibility, a refund, warranty coverage or delivery. A draft has not been sent and a suggested action has not been performed.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-history-identity-ambiguity",
    "title": "History: Keep duplicate or shared contact identities separate",
    "category": "customer_history",
    "partType": "general",
    "summary": "Keep duplicate or shared contact identities separate. A source-checked response and an explicit follow-up for the responsible team.",
    "content": "CUSTOMER / TEAM RESPONSE DRAFT\nWhen one phone or email matches more than one customer, show the ambiguity and review the exact order/contact evidence before linking records.\n\nCHECK THE EXACT RECORD\nNames, shared business numbers and reused emails can be ambiguous. Do not merge people simply to remove an empty field or improve a sync count.\n\nNEXT ACTION AND HISTORY\nRecord the authorized matching decision, reason and unchanged source identifiers.\n\nUSAGE\nReplace bracketed details only with verified information from the actual product, order, written policy or customer conversation. This is internal guidance, not a promise about inventory, compatibility, a refund, warranty coverage or delivery. A draft has not been sent and a suggested action has not been performed.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-history-quote-versions",
    "title": "History: Retain every quote and agreed term",
    "category": "customer_history",
    "partType": "general",
    "summary": "Retain every quote and agreed term. A source-checked response and an explicit follow-up for the responsible team.",
    "content": "CUSTOMER / TEAM RESPONSE DRAFT\nKeep the original quote, later revisions, customer acceptance evidence and the exact order created from it.\n\nCHECK THE EXACT RECORD\nCompare product identity, inclusions, price, shipping, deposits and written coverage across versions. Do not rewrite the earlier offer to match a later decision.\n\nNEXT ACTION AND HISTORY\nLink the final approved version and record any unresolved disagreement.\n\nUSAGE\nReplace bracketed details only with verified information from the actual product, order, written policy or customer conversation. This is internal guidance, not a promise about inventory, compatibility, a refund, warranty coverage or delivery. A draft has not been sent and a suggested action has not been performed.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-history-supplier-chain",
    "title": "History: Trace the unit from supplier offer to customer order",
    "category": "part_history",
    "partType": "general",
    "summary": "Trace the unit from supplier offer to customer order. A source-checked response and an explicit follow-up for the responsible team.",
    "content": "CUSTOMER / TEAM RESPONSE DRAFT\nLink the exact supplier, purchase order, offered unit reference, actual photos/test documents, inbound or direct shipment and customer order.\n\nCHECK THE EXACT RECORD\nKeep supplier statements attributed and record who checked them. A supplier payment or received invoice does not establish condition or customer delivery.\n\nNEXT ACTION AND HISTORY\nRetain the verified chain and flag any missing or conflicting identifiers.\n\nUSAGE\nReplace bracketed details only with verified information from the actual product, order, written policy or customer conversation. This is internal guidance, not a promise about inventory, compatibility, a refund, warranty coverage or delivery. A draft has not been sent and a suggested action has not been performed.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-history-returns-ledger",
    "title": "History: Keep refunds, replacements and costs traceable",
    "category": "customer_history",
    "partType": "general",
    "summary": "Keep refunds, replacements and costs traceable. A source-checked response and an explicit follow-up for the responsible team.",
    "content": "CUSTOMER / TEAM RESPONSE DRAFT\nRecord each approved financial event with its case/order reference, amount, currency, author and time. Separate expected costs from posted ledger entries.\n\nCHECK THE EXACT RECORD\nDo not edit a calculated profit total directly or erase a payment to hide a discrepancy. Use the authorized correction or reversal workflow.\n\nNEXT ACTION AND HISTORY\nOpen the underlying ledger entries and retain the correction reason and original event.\n\nUSAGE\nReplace bracketed details only with verified information from the actual product, order, written policy or customer conversation. This is internal guidance, not a promise about inventory, compatibility, a refund, warranty coverage or delivery. A draft has not been sent and a suggested action has not been performed.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-history-content-edits",
    "title": "History: Retain FAQ and rebuttal revisions",
    "category": "marketing_content",
    "partType": "general",
    "summary": "Retain FAQ and rebuttal revisions. A source-checked response and an explicit follow-up for the responsible team.",
    "content": "CUSTOMER / TEAM RESPONSE DRAFT\nSave proposed wording as a private draft, review the source and audience, and publish the exact approved version. Saved revision history retains the earlier wording.\n\nCHECK THE EXACT RECORD\nDo not treat a generated draft as an approved policy or a published page. Check factual claims against the exact product and written terms.\n\nNEXT ACTION AND HISTORY\nUse the content history view to identify author, change time, publication and prior text.\n\nUSAGE\nReplace bracketed details only with verified information from the actual product, order, written policy or customer conversation. This is internal guidance, not a promise about inventory, compatibility, a refund, warranty coverage or delivery. A draft has not been sent and a suggested action has not been performed.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-history-verbatim-upload",
    "title": "History: Import old scripts without dropping words",
    "category": "customer_history",
    "partType": "general",
    "summary": "Import old scripts without dropping words. A source-checked response and an explicit follow-up for the responsible team.",
    "content": "CUSTOMER / TEAM RESPONSE DRAFT\nUse the complete-content upload to preserve a UTF-8 text, Markdown, CSV or JSON file as ordered private sections. Review the original preview and every saved section.\n\nCHECK THE EXACT RECORD\nThe upload verifies exact saved text and an original-text SHA-256. Do not mistake a partial upload for completion or publish unreviewed legacy claims.\n\nNEXT ACTION AND HISTORY\nKeep the original file, review each section and publish only the approved department guidance.\n\nUSAGE\nReplace bracketed details only with verified information from the actual product, order, written policy or customer conversation. This is internal guidance, not a promise about inventory, compatibility, a refund, warranty coverage or delivery. A draft has not been sent and a suggested action has not been performed.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-history-customer-privacy",
    "title": "History: Handle customer correction and privacy requests",
    "category": "customer_history",
    "partType": "general",
    "summary": "Handle customer correction and privacy requests. A source-checked response and an explicit follow-up for the responsible team.",
    "content": "CUSTOMER / TEAM RESPONSE DRAFT\nRecord the request and use the company’s authorized identity-verification and handling process. Explain the actual next step without promising an unsupported deadline or outcome.\n\nCHECK THE EXACT RECORD\nDo not disclose another person’s records, collect unnecessary sensitive information or silently erase an audit record. Keep case notes relevant to the request.\n\nNEXT ACTION AND HISTORY\nAssign the authorized reviewer and retain the recorded decision and action.\n\nUSAGE\nReplace bracketed details only with verified information from the actual product, order, written policy or customer conversation. This is internal guidance, not a promise about inventory, compatibility, a refund, warranty coverage or delivery. A draft has not been sent and a suggested action has not been performed.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  },
  {
    "id": "builtin-history-test-records",
    "title": "History: Keep tests visible without mixing them into operations",
    "category": "customer_history",
    "partType": "general",
    "summary": "Keep tests visible without mixing them into operations. A source-checked response and an explicit follow-up for the responsible team.",
    "content": "CUSTOMER / TEAM RESPONSE DRAFT\nClassify test records explicitly and review the selected reporting scope. Keep unreviewed, production and test states distinct.\n\nCHECK THE EXACT RECORD\nA name containing “test” is a review clue, not proof by itself. Avoid silently deleting customer data or reporting filtered records as nonexistent.\n\nNEXT ACTION AND HISTORY\nSave the classification decision, reason and source record; use the correct scope in reports.\n\nUSAGE\nReplace bracketed details only with verified information from the actual product, order, written policy or customer conversation. This is internal guidance, not a promise about inventory, compatibility, a refund, warranty coverage or delivery. A draft has not been sent and a suggested action has not been performed.",
    "audience": [
      "sales_agent",
      "support_team",
      "buying_team",
      "finance_team",
      "developer_team"
    ],
    "sourceLabel": "AUAPW operational guidance; verify product specifications and written store policies before promising an outcome."
  }
];
