'use client'

import { useId, useState } from 'react'
import Link from 'next/link'
import { ChevronDown } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { getProductHelp, PRODUCT_POLICY_GUIDANCE, PRODUCT_POLICY_LINKS } from '@/lib/product-policy-guidance'

interface ProductFAQProps {
  productType: string
}

export function ProductFAQ({ productType }: ProductFAQProps) {
  const accordionId = useId()
  const [expandedIndex, setExpandedIndex] = useState<number | null>(null)
  const faqs = getProductHelp(productType)

  return (
    <section className="py-16 bg-card/30 border-t border-border">
      <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="text-center mb-12">
          <h2 className="text-3xl sm:text-4xl font-bold tracking-tight mb-4">Frequently Asked Questions</h2>
          <p className="text-lg text-muted-foreground">Get answers to common questions about {productType} products</p>
        </div>

        <div className="space-y-3">
          {faqs.map((faq, index) => (
            <div
              key={faq.question}
              className="bg-background border border-border rounded-lg overflow-hidden transition-all duration-200 hover:border-primary/50"
            >
              <button
                type="button"
                id={`${accordionId}-question-${index}`}
                aria-expanded={expandedIndex === index}
                aria-controls={`${accordionId}-answer-${index}`}
                onClick={() => setExpandedIndex(expandedIndex === index ? null : index)}
                className="w-full px-6 py-4 flex items-center justify-between hover:bg-primary/5 transition-colors"
              >
                <span className="text-left font-semibold text-foreground pr-4">{faq.question}</span>
                <ChevronDown
                  aria-hidden="true"
                  className={`w-5 h-5 text-primary flex-shrink-0 transition-transform duration-200 ${
                    expandedIndex === index ? 'rotate-180' : ''
                  }`}
                />
              </button>

              <div
                id={`${accordionId}-answer-${index}`}
                aria-labelledby={`${accordionId}-question-${index}`}
                hidden={expandedIndex !== index}
                className="px-6 py-4 bg-primary/5 border-t border-border"
              >
                <p className="text-muted-foreground leading-relaxed">{faq.answer}</p>
                <Link href={faq.link.href} className="mt-3 inline-block text-sm font-medium text-primary underline underline-offset-4">
                  {faq.link.label}
                </Link>
              </div>
            </div>
          ))}
        </div>

        <div className="mt-12 p-6 bg-primary/10 border border-primary/30 rounded-lg">
          <h3 className="font-semibold mb-2">Still have questions?</h3>
          <p className="text-sm text-muted-foreground mb-4">
            Ask the parts team to confirm the exact unit, fitment evidence and written terms for your order.
          </p>
          <div className="flex gap-2 flex-wrap">
            <Button variant="outline" asChild>
              <a href={PRODUCT_POLICY_GUIDANCE.phoneHref}>Call {PRODUCT_POLICY_GUIDANCE.phone}</a>
            </Button>
            <Button variant="outline" asChild>
              <Link href={PRODUCT_POLICY_LINKS.contact.href}>{PRODUCT_POLICY_LINKS.contact.label}</Link>
            </Button>
          </div>
        </div>
      </div>
    </section>
  )
}
