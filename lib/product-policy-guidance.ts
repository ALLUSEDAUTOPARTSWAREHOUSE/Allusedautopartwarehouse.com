import { PHONE_DISPLAY, PHONE_HREF, RETURNS, SHIPPING, WARRANTY_SUMMARY } from '@/lib/site-policy'

/** Product help uses consistent summaries; disputed terms need order-specific verification. */
export const PRODUCT_POLICY_LINKS = {
  shipping: { href: '/shipping-policy', label: 'Read the Shipping Policy' },
  returns: { href: '/return-policy', label: 'Read the Returns & Warranty Policy' },
  contact: { href: '/contact', label: 'Contact the parts team' },
} as const

export const PRODUCT_POLICY_GUIDANCE = {
  phone: PHONE_DISPLAY,
  phoneHref: PHONE_HREF,
  fixedPriceShipping: SHIPPING.price,
  fixedPriceShippingLabel: SHIPPING.label,
  warrantySummary: WARRANTY_SUMMARY,
  returnWindow: RETURNS.window,
  deliveryEstimate: 'Ask the parts team to confirm the current dispatch and delivery estimate for your exact order and destination. Review the Shipping Policy and retain the written order confirmation.',
  freightCoverage: 'Confirm the receiving address, liftgate needs, included freight services, insurance coverage and damage-reporting instructions against your written order confirmation and the Shipping Policy.',
  tracking: 'Use your customer dashboard or secure invoice link to review recorded shipment details. When a carrier and tracking number are available, check the carrier for its latest scan information.',
  inspection: 'Ask for the available inspection or test documentation for the exact unit. Confirm the recorded condition and any missing evidence with the parts team before relying on a testing claim.',
  mileage: 'Use the mileage recorded for the exact offered unit. If mileage or its source is not provided, ask the parts team to confirm it. A pricing tier alone does not establish mileage or remaining service life.',
  core: 'Ask the parts team to confirm any core charge, core-return requirement or applicable exception in the written terms for the exact unit before payment.',
} as const

export type ProductHelpItem = { question: string; answer: string; link: { href: string; label: string } }

export function getProductHelp(productType: string): ProductHelpItem[] {
  const type = productType.toLowerCase()
  const warranty: ProductHelpItem = {
    question: 'Which warranty terms apply?',
    answer: `The current policy summary is ${PRODUCT_POLICY_GUIDANCE.warrantySummary}. Review the written policy for eligibility, exclusions and claim steps, and confirm the coverage supplied with your exact part.`,
    link: PRODUCT_POLICY_LINKS.returns,
  }
  const fitment: ProductHelpItem = {
    question: 'How do I confirm that this part fits my vehicle?',
    answer: 'Share the vehicle details, VIN when available, and the exact engine, transmission or part code with the parts team. Request documented confirmation for the offered unit; a similar title, image or vehicle model alone is not a confirmed match.',
    link: PRODUCT_POLICY_LINKS.contact,
  }
  const common: ProductHelpItem[] = [
    { question: 'When will my order arrive?', answer: PRODUCT_POLICY_GUIDANCE.deliveryEstimate, link: PRODUCT_POLICY_LINKS.shipping },
    {
      question: 'What return window should I review?',
      answer: `The current published summary is ${PRODUCT_POLICY_GUIDANCE.returnWindow}. Eligibility, condition requirements, authorization and any approved refund or replacement follow the written policy and your order terms. Contact support before returning a part.`,
      link: PRODUCT_POLICY_LINKS.returns,
    },
    { question: 'How can I check shipment progress?', answer: PRODUCT_POLICY_GUIDANCE.tracking, link: PRODUCT_POLICY_LINKS.shipping },
  ]
  if (type.includes('engine')) return [
    fitment, warranty,
    { question: 'What inspection information is available for this engine?', answer: PRODUCT_POLICY_GUIDANCE.inspection, link: PRODUCT_POLICY_LINKS.contact },
    { question: 'How should I compare mileage options?', answer: PRODUCT_POLICY_GUIDANCE.mileage, link: PRODUCT_POLICY_LINKS.contact },
    { question: 'Is there a core requirement?', answer: PRODUCT_POLICY_GUIDANCE.core, link: PRODUCT_POLICY_LINKS.contact },
    { question: 'What should my installer confirm?', answer: 'Ask a qualified installer to confirm vehicle compatibility, the included components and the vehicle-specific installation requirements. Review the written warranty conditions before installation.', link: PRODUCT_POLICY_LINKS.returns },
    ...common,
  ]
  if (type.includes('transmission')) return [
    fitment, warranty,
    { question: 'What inspection information is available for this transmission?', answer: PRODUCT_POLICY_GUIDANCE.inspection, link: PRODUCT_POLICY_LINKS.contact },
    { question: 'Which freight and delivery services are included?', answer: PRODUCT_POLICY_GUIDANCE.freightCoverage, link: PRODUCT_POLICY_LINKS.shipping },
    { question: 'What if I have a compatibility or condition concern?', answer: 'Contact the parts team with your order reference, the exact unit identifiers and the available evidence. Request the applicable authorization and next steps under the written return and warranty terms.', link: PRODUCT_POLICY_LINKS.returns },
    ...common,
  ]
  return [fitment, warranty, ...common]
}
