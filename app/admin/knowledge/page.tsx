import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { BookOpen, Car } from 'lucide-react'
import { getAdminSession } from '@/lib/admin-auth'
import { BRAND_DIRECTORY } from '@/lib/brand-catalog'
import { KnowledgeLibrary } from '@/components/knowledge/knowledge-library'
import { KnowledgeManager } from '@/components/knowledge/knowledge-manager'
import { KnowledgeHistory } from '@/components/knowledge/knowledge-history'
import { KnowledgeUploadPanel } from '@/components/knowledge/knowledge-upload'
import { KNOWLEDGE_COLLECTIONS, KNOWLEDGE_COLLECTION_LABELS, type KnowledgeCollection } from '@/lib/knowledge-policy'
import { AssistantPanel } from '@/components/admin/assistant-panel'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Parts knowledge | AUAPW Admin', robots: { index: false, follow: false } }
type Query = { articleId?: string | string[]; edit?: string | string[]; copy?: string | string[]; new?: string | string[]; manage?: string | string[]; brand?: string | string[]; collection?: string | string[]; upload?: string | string[]; history?: string | string[] }
const articleId = (value: unknown): value is string => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,160}$/.test(value)

export default async function AdminKnowledgePage({ searchParams }: { searchParams: Promise<Query> }) {
  if (!await getAdminSession()) redirect('/admin/login')
  const query = await searchParams
  if ((query.articleId !== undefined && !articleId(query.articleId)) || (query.copy !== undefined && !articleId(query.copy))
    || (query.edit !== undefined && (typeof query.edit !== 'string' || !/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(query.edit)))
    || (query.brand !== undefined && (typeof query.brand !== 'string' || !/^[a-z0-9-]{1,60}$/.test(query.brand)))
    || [query.new, query.manage, query.upload].some(value => value !== undefined && value !== '1')
    || (query.collection !== undefined && !KNOWLEDGE_COLLECTIONS.includes(query.collection as KnowledgeCollection))
    || (query.history !== undefined && (typeof query.history !== 'string' || (query.history !== 'all' && !/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(query.history))))
    || (query.manage !== undefined && [query.articleId, query.upload, query.history].some(value => value !== undefined))
    || [query.articleId, query.edit, query.copy, query.new, query.upload, query.history].filter(value => value !== undefined).length > 1) notFound()
  const managed = Boolean(query.edit || query.copy || query.new || query.manage)
  const selectedId = typeof query.articleId === 'string' ? query.articleId : null
  const editId = typeof query.edit === 'string' ? query.edit : null
  const copyId = typeof query.copy === 'string' ? query.copy : null
  const brand = typeof query.brand === 'string' ? query.brand : ''
  const collection = (query.collection || 'all') as KnowledgeCollection
  const reading = !managed && !query.upload && !query.history
  const brands = BRAND_DIRECTORY.map(({ slug, label }) => ({ slug, label }))
  const contextPrompt = selectedId
    ? `Open the exact published knowledge article ${selectedId} with the knowledge retrieval tool. Explain its guidance for this customer situation, cite the article, and distinguish general guidance from facts that require a current product, order or lead lookup. Ask me for the missing case details.`
    : editId
      ? `Read the managed guidance article ${editId} with readManagedKnowledge. Keep private draft text separate from the current published version. Check for unsupported product, compatibility, price, warranty, shipping or diagnostic claims. Propose improvements for me to review; do not claim you saved or published it.`
      : query.history
        ? `Use listKnowledgeRevisions to review saved article history${query.history === 'all' ? '' : ` for article ${query.history}`}. Ask which exact revision to read and retrieve its saved snapshot. Label historical and private text; do not treat it as the current published policy.`
        : query.upload
          ? 'Show the complete-text knowledge upload controls and explain the review and private-draft steps. I must select and review the file in the upload workspace. Do not claim a file has already been uploaded, saved or published.'
          : managed
            ? 'Use searchManagedKnowledge to list the current administrator articles and private drafts. Ask which exact article to review, then use readManagedKnowledge. Label private content; do not publish or change it.'
            : `Search the published AUAPW knowledge using collection "${collection}" (${KNOWLEDGE_COLLECTION_LABELS[collection]}). Retrieve exact relevant articles and cite their source links and versions. Ask for my question and missing vehicle or record details before making a specific claim.`
  return <div className="mx-auto max-w-7xl space-y-6">
    <header className="flex flex-wrap items-start justify-between gap-4"><div><p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-primary"><BookOpen className="size-4" aria-hidden="true" />Internal parts library</p><h1 className="mt-2 text-3xl font-bold">Knowledge & customer guidance</h1><p className="mt-3 max-w-3xl text-sm leading-6 text-muted-foreground">Find indexed engine and transmission guidance, fitment questions, customer responses and workshop handoff checklists. Review source labels and exact business records before confirming an outcome.</p></div><Link href="/admin/products" className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-border px-4 py-2 text-sm font-medium hover:bg-muted"><Car className="size-4" aria-hidden="true" />Open brand inventory</Link></header>
    <nav aria-label="Knowledge workspace" className="flex flex-wrap gap-2 border-b border-border pb-4">{[
      ...KNOWLEDGE_COLLECTIONS.map(value => ({ href: `/admin/knowledge?collection=${value}`, label: KNOWLEDGE_COLLECTION_LABELS[value], active: reading && collection === value })),
      { href: '/admin/knowledge?manage=1', label: 'Drafts & publication', active: managed },
      { href: '/admin/knowledge?upload=1', label: 'Upload complete content', active: Boolean(query.upload) },
      { href: '/admin/knowledge?history=all', label: 'Saved revision history', active: Boolean(query.history) },
    ].map(tab => <Link key={tab.href} href={tab.href} aria-current={tab.active ? 'page' : undefined} className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold ${tab.active ? 'bg-primary text-primary-foreground' : 'border border-border hover:bg-muted'}`}>{tab.label}</Link>)}</nav>
    {query.upload ? <KnowledgeUploadPanel brands={brands} /> : query.history ? <KnowledgeHistory key={String(query.history)} articleId={query.history === 'all' ? null : String(query.history)} /> : managed ? <KnowledgeManager key={editId || copyId || (query.new ? 'new' : 'index')} brands={brands} articleId={editId} copyId={copyId} createNew={query.new === '1'} /> : <KnowledgeLibrary key={`${brand}:${collection}`} mode="admin" brands={brands} articleId={selectedId} initialBrand={brand} collection={collection} />}
    <section id="knowledge-ai" className="scroll-mt-6" aria-label="Knowledge AI assistant"><AssistantPanel key={selectedId || editId || 'knowledge'} initialWorkspace="knowledge" layout="full" contextPrompt={contextPrompt} /></section>
  </div>
}
