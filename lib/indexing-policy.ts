/** Keep public indexing URLs independent of preview hosts and request headers. */
export const PUBLIC_SITE_URL = 'https://www.allusedautopartswarehouse.com'

/** Auth still controls access; these response headers control search indexing. */
export const PRIVATE_PAGE_PREFIXES = [
  '/admin', '/staff', '/account', '/customer', '/sign-in', '/sign-up',
  '/dashboard', '/checkout', '/cart', '/wishlist', '/seller', '/buyer',
  '/portal', '/chat', '/invoice', '/orders', '/email-preview',
  '/test-plan', '/responsive-preview',
] as const

export const PRIVATE_ROBOTS_HEADER = 'noindex, nofollow, noarchive'
