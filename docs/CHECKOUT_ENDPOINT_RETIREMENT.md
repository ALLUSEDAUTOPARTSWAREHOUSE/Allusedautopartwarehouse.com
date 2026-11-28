# Retired prototype checkout endpoint

`POST /api/checkout` is retired and always returns HTTP 410 with `CHECKOUT_RETIRED` and the internal recovery URL `/checkout`. It does not read the request body, query the database, create an order, contact Stripe or redirect a payment POST.

The former endpoint constructed payment line items from a simulated `Part` priced at `$99.99`, rather than the current catalog. Repository call-site inspection found no active storefront caller. The old `PHASE_1_IMPLEMENTATION.md` describes that historical prototype and is not the current checkout contract.

The existing storefront remains on `/checkout`. Its non-card order path uses `/api/orders`; its card form uses `/api/checkout/stripe/session` and reads the result through `/api/checkout/stripe/session/[sessionId]`. Those paths retain their current catalog pricing, policy acceptance and displayed-total verification. The retirement does not alter those routes or select a different payment method.

The checkout regression suite verifies that even a forged client price or listing payload cannot cause the retired route to load payment/database dependencies or consume the payload. It also continues to exercise current catalog prices, quantity caps, availability, shipping and the supported card integration. No live payment was created to verify this change.
