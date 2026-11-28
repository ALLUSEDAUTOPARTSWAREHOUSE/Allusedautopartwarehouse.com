import { notFound, redirect } from 'next/navigation'
import { getAdminSession } from '@/lib/admin-auth'
import { productEditorTargetSchema } from '@/lib/product-editor-policy'
import { ProductDetailEditor } from '@/components/admin/product-detail-editor'
import { AssistantPanel } from '@/components/admin/assistant-panel'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Edit Catalog Product | AUAPW Admin', robots: { index: false, follow: false } }

export default async function CatalogProductEditorPage({ params }: { params: Promise<{ brand: string; slug: string }> }) {
  if (!(await getAdminSession())) redirect('/admin/login')
  const { brand, slug } = await params
  const target = productEditorTargetSchema.safeParse({ kind: 'catalog', brand, slug })
  if (!target.success) notFound()
  return <div className="space-y-8"><ProductDetailEditor target={target.data} /><section aria-label="Product knowledge assistant"><AssistantPanel layout="full" contextPrompt={`Review the exact catalog product with brand ${brand} and slug ${slug}. Retrieve its published record and relevant internal knowledge before answering. Help me improve the product description and identify missing fitment or condition evidence. A private draft may differ from published data; ask for its text if needed. Propose edits for my review without claiming that you saved or published them.`} /></section></div>
}
