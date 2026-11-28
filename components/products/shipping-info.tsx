'use client'

import Link from 'next/link'
import { Truck, Clock, DollarSign, Package, MapPin, Shield } from 'lucide-react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { PRODUCT_POLICY_GUIDANCE, PRODUCT_POLICY_LINKS } from '@/lib/product-policy-guidance'

export function ShippingInfo() {
  const shippingOptions = [
    {
      icon: Truck,
      title: 'Fixed-Price Checkout Shipping',
      description: PRODUCT_POLICY_GUIDANCE.fixedPriceShippingLabel,
      price: new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(PRODUCT_POLICY_GUIDANCE.fixedPriceShipping),
      details: 'Applies to fixed-price purchases. Quote-only reservations have a separate delivery selection; confirm the final charge in your written quote.'
    },
    {
      icon: Clock,
      title: 'Order-Specific Delivery Estimate',
      description: 'Confirm for your destination',
      price: 'Confirm estimate',
      details: PRODUCT_POLICY_GUIDANCE.deliveryEstimate
    },
    {
      icon: Package,
      title: 'Recorded Shipment Progress',
      description: 'Customer dashboard or secure invoice',
      price: 'Check updates',
      details: PRODUCT_POLICY_GUIDANCE.tracking
    },
    {
      icon: MapPin,
      title: 'Freight Requirements',
      description: 'Review the written order terms',
      price: 'Confirm services',
      details: PRODUCT_POLICY_GUIDANCE.freightCoverage
    }
  ]

  const orderChecks = [
    {
      step: '1',
      title: 'Keep Your Reference',
      description: 'Retain the order reference, secure invoice and written quote or order confirmation.'
    },
    {
      step: '2',
      title: 'Review the Exact Unit',
      description: 'Confirm the offered part, available condition evidence and applicable warranty terms.'
    },
    {
      step: '3',
      title: 'Confirm Delivery Details',
      description: 'Check the receiving address, delivery services, freight charge and current estimate.'
    },
    {
      step: '4',
      title: 'Check Recorded Tracking',
      description: 'Review recorded shipment details and consult the carrier when a tracking number is available.'
    }
  ]

  return (
    <section className="py-16 bg-background border-t border-border">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="text-center mb-12">
          <h2 className="text-3xl sm:text-4xl font-bold tracking-tight mb-4">Shipping & Delivery</h2>
          <p className="text-lg text-muted-foreground">Review shipping charges and confirm delivery details for your exact order.</p>
        </div>

        {/* Shipping Options Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 mb-16">
          {shippingOptions.map((option, index) => {
            const IconComponent = option.icon
            return (
              <Card key={index} className="border-border hover:border-primary/50 transition-all">
                <CardHeader className="pb-3">
                  <div className="flex items-start justify-between mb-2">
                    <IconComponent aria-hidden="true" className="w-6 h-6 text-primary flex-shrink-0" />
                  </div>
                  <CardTitle className="text-lg">{option.title}</CardTitle>
                  <CardDescription>{option.description}</CardDescription>
                </CardHeader>
                <CardContent className="space-y-2">
                  <div className="text-2xl font-bold text-primary">{option.price}</div>
                  <p className="text-sm text-muted-foreground">{option.details}</p>
                </CardContent>
              </Card>
            )
          })}
        </div>

        {/* Order checks do not imply that these operational events have occurred. */}
        <div className="mb-16">
          <h3 className="text-2xl font-bold mb-8">Before and After Dispatch</h3>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
            {orderChecks.map((item) => (
              <div key={item.step} className="flex flex-col items-center">
                <div className="w-12 h-12 rounded-full bg-primary text-primary-foreground flex items-center justify-center font-bold mb-3 flex-shrink-0">
                  {item.step}
                </div>
                <h4 className="font-semibold text-center mb-1">{item.title}</h4>
                <p className="text-xs text-muted-foreground text-center">{item.description}</p>
              </div>
            ))}
          </div>
        </div>

        {/* Consistent policy summaries link to their written conditions. */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <Card className="border-border bg-primary/5">
            <CardHeader>
              <Shield aria-hidden="true" className="w-8 h-8 text-primary mb-2" />
              <CardTitle>Warranty Terms</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-sm text-muted-foreground">
                {PRODUCT_POLICY_GUIDANCE.warrantySummary}. Review the coverage, exclusions and claim steps that apply to your exact part.
              </p>
              <Link href={PRODUCT_POLICY_LINKS.returns.href} className="mt-3 inline-block text-sm font-medium text-primary underline underline-offset-4">{PRODUCT_POLICY_LINKS.returns.label}</Link>
            </CardContent>
          </Card>

          <Card className="border-border bg-primary/5">
            <CardHeader>
              <DollarSign aria-hidden="true" className="w-8 h-8 text-primary mb-2" />
              <CardTitle>Return Eligibility</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-sm text-muted-foreground">
                {PRODUCT_POLICY_GUIDANCE.returnWindow}. Review eligibility, authorization and condition requirements before returning a part. Any approved refund or replacement follows the written terms.
              </p>
              <Link href={PRODUCT_POLICY_LINKS.returns.href} className="mt-3 inline-block text-sm font-medium text-primary underline underline-offset-4">{PRODUCT_POLICY_LINKS.returns.label}</Link>
            </CardContent>
          </Card>

          <Card className="border-border bg-primary/5">
            <CardHeader>
              <Package aria-hidden="true" className="w-8 h-8 text-primary mb-2" />
              <CardTitle>Freight and Damage Terms</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-sm text-muted-foreground">
                Confirm the shipment coverage, delivery inspection and damage-reporting steps for your order. Ask the parts team for the applicable claim instructions and retain the available evidence.
              </p>
              <Link href={PRODUCT_POLICY_LINKS.shipping.href} className="mt-3 inline-block text-sm font-medium text-primary underline underline-offset-4">{PRODUCT_POLICY_LINKS.shipping.label}</Link>
            </CardContent>
          </Card>
        </div>

        <div className="mt-12 p-6 bg-card border border-border rounded-lg">
          <h3 className="font-semibold mb-3">Questions About a Shipment?</h3>
          <p className="text-sm text-muted-foreground">
            Have your order reference, written confirmation and any relevant photos or documents ready. Contact the parts team for order-specific delivery, return or claim instructions.
          </p>
          <div className="mt-4 flex flex-wrap gap-x-5 gap-y-3 text-sm font-medium text-primary">
            <Link href={PRODUCT_POLICY_LINKS.contact.href} className="underline underline-offset-4">{PRODUCT_POLICY_LINKS.contact.label}</Link>
            <Link href={PRODUCT_POLICY_LINKS.shipping.href} className="underline underline-offset-4">{PRODUCT_POLICY_LINKS.shipping.label}</Link>
            <a href={PRODUCT_POLICY_GUIDANCE.phoneHref} className="underline underline-offset-4">Call {PRODUCT_POLICY_GUIDANCE.phone}</a>
          </div>
        </div>
      </div>
    </section>
  )
}
