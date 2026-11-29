import type { Metadata } from 'next'
export const metadata: Metadata = { referrer: 'no-referrer', robots: { index: false, follow: false } }
export default function InvitationSetupLayout({ children }: { children: React.ReactNode }) { return children }
