import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { BookOpen, Car } from 'lucide-react'
import { getStaffSession } from '@/lib/staff-auth'
import { PortalCatalog } from '@/components/knowledge/portal-catalog'
import { AssistantPanel } from '@/components/admin/assistant-panel'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Brand product catalog | AUAPW Staff', robots: { index: false, follow: false } }
type Query = { brand?: string | string[]; q?: string | string[]; page?: string | string[] }

export default async function StaffCatalogPage({ searchParams }: { searchParams: Promise<Query> }) {
  const staff = await getStaffSession()
  if (!staff) redirect('/staff/login')
  const query = await searchParams
  if ((query.brand !== undefined && (typeof query.brand !== 'string' || (query.brand !== '' && !/^[a-z0-9-]{1,60}$/.test(query.brand))))
    || (query.q !== undefined && (typeof query.q !== 'string' || query.q.length > 120))
    || (query.page !== undefined && (typeof query.page !== 'string' || !/^[1-9][0-9]{0,3}$/.test(query.page) || Number(query.page) > 1000))) notFound()
  const brand = typeof query.brand === 'string' ? query.brand : ''
  const q = typeof query.q === 'string' ? query.q.trim() : ''
  const page = typeof query.page === 'string' ? Number(query.page) : 1
  if (staff.accessLevel === 'all') {
    const params = new URLSearchParams()
    if (brand) params.set('brand', brand)
    if (q) params.set('q', q)
    redirect(`/admin/products${params.size ? `?${params}` : ''}`)
  }
  return <main className="mx-auto max-w-7xl space-y-6 px-5 py-10">
    <header className="flex flex-wrap items-start justify-between gap-4"><div><p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-primary"><Car className="size-4" aria-hidden="true" />Published inventory inside your portal</p><h1 className="mt-2 text-3xl font-bold">Brand catalog & exact product records</h1><p className="mt-3 max-w-3xl text-sm leading-6 text-muted-foreground">Choose a brand, search its engine and transmission records, and open the exact product for recorded pricing, images, stock and specifications.</p></div><Link href="/staff/knowledge" className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-border px-4 py-2 text-sm font-medium hover:bg-muted"><BookOpen className="size-4" aria-hidden="true" />Parts knowledge</Link></header>
    <PortalCatalog key={`${brand}:${q}:${page}`} brand={brand} q={q} page={page} />
    <section aria-label="Catalog AI assistant"><AssistantPanel staffRole={staff.role} layout="full" contextPrompt={`Search the current published product catalog${brand ? ` for brand ${brand}` : ''}${q ? ` using ${q}` : ''}. Help me compare the exact recorded price, stock, condition and vehicle details. Cite the internal product links and ask for missing fitment information; do not guess compatibility or supplier availability.`} /></section>
  </main>
}
