import { redirect } from 'next/navigation'
import { getAdminSession } from '@/lib/admin-auth'
import { BRAND_DIRECTORY } from '@/lib/brand-catalog'
import { productEditorTargetSchema } from '@/lib/product-editor-policy'
import { ContentStudioClient } from '@/components/admin/content-studio-client'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Content Studio | AUAPW Admin', robots: { index: false, follow: false } }
export default async function ContentStudioPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  if (!await getAdminSession()) redirect('/admin/login')
  const search = await searchParams
  const target = productEditorTargetSchema.safeParse(search.kind === 'listing' ? { kind: 'listing', id: search.id } : { kind: search.kind, brand: search.brand, slug: search.slug })
  return <ContentStudioClient brands={BRAND_DIRECTORY.map(({ slug, label }) => ({ slug, label }))} initialTarget={target.success ? target.data : undefined} />
}
