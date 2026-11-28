/**
 * Retired prototype checkout. It used simulated listing prices and is not a
 * supported payment path. Never forward its payload into a payment session.
 * The storefront reviews current catalog prices at /checkout and uses the
 * separately validated order and Stripe-session endpoints.
 */
export async function POST() {
  return Response.json({
    error: 'This checkout endpoint is no longer supported. Return to checkout to review current prices and place your order.',
    code: 'CHECKOUT_RETIRED',
    checkoutUrl: '/checkout',
  }, {
    status: 410,
    headers: { 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' },
  })
}
