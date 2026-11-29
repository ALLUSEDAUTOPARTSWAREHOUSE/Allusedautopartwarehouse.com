import { notFound, redirect } from 'next/navigation'
import { getAdminSession } from '@/lib/admin-auth'
import { productEditorTargetSchema } from '@/lib/product-editor-policy'
import { ProductDetailEditor } from '@/components/admin/product-detail-editor'
import { AssistantPanel } from '@/components/admin/assistant-panel'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Edit Inventory Product | AUAPW Admin', robots: { index: false, follow: false } }

export default async function InventoryProductEditorPage({ params }: { params: Promise<{ id: string }> }) {
  if (!(await getAdminSession())) redirect('/admin/login')
  const { id } = await params
  const target = productEditorTargetSchema.safeParse({ kind: 'listing', id })
  if (!target.success) notFound()
  return <div className="space-y-8"><ProductDetailEditor target={target.data} /><section aria-label="Inventory product knowledge assistant"><AssistantPanel layout="full" contextPrompt={`I am reviewing inventory listing ${id} inside the product editor. Help me review its description, price, condition and compatibility evidence. Retrieve an exact linked published product if one is available; otherwise ask me for its recorded details and brand. Use internal parts knowledge, distinguish private drafts from published values, and propose changes for review without claiming you saved or published them.`} /></section></div>
}
