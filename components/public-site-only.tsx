'use client'

import { useEffect, type ReactNode } from 'react'
import { usePathname } from 'next/navigation'
import { Analytics } from '@vercel/analytics/next'
import { SpeedInsights } from '@vercel/speed-insights/next'
import { filterPublicTelemetry, isPrivatePortalPath } from '@/lib/public-site-privacy'

export function PublicSiteOnly({ children }: { children: ReactNode }) {
  const privatePage = isPrivatePortalPath(usePathname())
  useEffect(() => {
    if (privatePage && typeof window.Intercom === 'function') window.Intercom('shutdown')
  }, [privatePage])
  return privatePage ? null : children
}

export function PublicTelemetry() {
  const privatePage = isPrivatePortalPath(usePathname())
  // The callback also filters events from scripts loaded on a previous public
  // page before a client navigation entered the private portal.
  return privatePage ? null : <><Analytics beforeSend={filterPublicTelemetry} /><SpeedInsights beforeSend={filterPublicTelemetry} /></>
}
