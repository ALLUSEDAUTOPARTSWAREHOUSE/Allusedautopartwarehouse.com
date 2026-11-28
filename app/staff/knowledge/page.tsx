import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { BookOpen, Car } from 'lucide-react'
import { getStaffSession } from '@/lib/staff-auth'
import { BRAND_DIRECTORY } from '@/lib/brand-catalog'
import { KnowledgeLibrary } from '@/components/knowledge/knowledge-library'
import { KNOWLEDGE_COLLECTIONS, KNOWLEDGE_COLLECTION_LABELS, type KnowledgeCollection } from '@/lib/knowledge-policy'
import { AssistantPanel } from '@/components/admin/assistant-panel'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Parts knowledge | AUAPW Staff', robots: { index: false, follow: false } }
type Query = { articleId?: string | string[]; brand?: string | string[]; collection?: string | string[] }

export default async function StaffKnowledgePage({ searchParams }: { searchParams: Promise<Query> }) {
  const staff = await getStaffSession()
  if (!staff) redirect('/staff/login')
  const query = await searchParams
  if ((query.articleId !== undefined && (typeof query.articleId !== 'string' || !/^[a-zA-Z0-9_-]{1,160}$/.test(query.articleId)))
    || (query.brand !== undefined && (typeof query.brand !== 'string' || !/^[a-z0-9-]{1,60}$/.test(query.brand)))
    || (query.collection !== undefined && !KNOWLEDGE_COLLECTIONS.includes(query.collection as KnowledgeCollection))) notFound()
  const articleId = typeof query.articleId === 'string' ? query.articleId : null
  const brand = typeof query.brand === 'string' ? query.brand : ''
  const collection = (query.collection || 'all') as KnowledgeCollection
  if (staff.accessLevel === 'all') {
    const params = new URLSearchParams()
    if (articleId) params.set('articleId', articleId)
    if (brand) params.set('brand', brand)
    if (collection !== 'all') params.set('collection', collection)
    redirect(`/admin/knowledge${params.size ? `?${params}` : ''}`)
  }
  const contextPrompt = articleId
    ? `Retrieve the exact published article ${articleId} using the knowledge tool, and explain how I can apply it to my assigned customer work. Cite its source and identify missing product or customer facts. Do not treat general guidance as confirmed fitment, stock, policy entitlement or a diagnosis.`
    : `Find the published guidance available to my department using collection "${collection}" (${KNOWLEDGE_COLLECTION_LABELS[collection]}). Ask for my question, retrieve and cite the relevant full article and its version, and identify missing product or assigned-customer facts. History playbooks are guidance, not other customers' records.`
  return <main className="mx-auto max-w-7xl space-y-6 px-5 py-10">
    <header className="flex flex-wrap items-start justify-between gap-4"><div><p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-primary"><BookOpen className="size-4" aria-hidden="true" />Your team&apos;s published guidance</p><h1 className="mt-2 text-3xl font-bold">Parts knowledge & customer answers</h1><p className="mt-3 max-w-3xl text-sm leading-6 text-muted-foreground">Search reviewed engine, transmission, fitment, sales and support guidance. This library shows published articles available to your department.</p></div><Link href="/staff/catalog" className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-border px-4 py-2 text-sm font-medium hover:bg-muted"><Car className="size-4" aria-hidden="true" />Open brand catalog</Link></header>
    <nav aria-label="Team knowledge collections" className="flex flex-wrap gap-2">{KNOWLEDGE_COLLECTIONS.map(value => <Link key={value} href={`/staff/knowledge?collection=${value}`} aria-current={value === collection ? 'page' : undefined} className={`rounded-lg border px-4 py-2 text-sm font-semibold ${value === collection ? 'border-primary bg-primary text-primary-foreground' : 'border-border hover:bg-muted'}`}>{KNOWLEDGE_COLLECTION_LABELS[value]}</Link>)}</nav>
    <KnowledgeLibrary key={`${brand}:${collection}`} mode="staff" articleId={articleId} initialBrand={brand} collection={collection} brands={BRAND_DIRECTORY.map(({ slug, label }) => ({ slug, label }))} />
    <section id="knowledge-ai" className="scroll-mt-6" aria-label="Team knowledge assistant"><AssistantPanel key={articleId || staff.role} staffRole={staff.role} layout="full" contextPrompt={contextPrompt} /></section>
  </main>
}
