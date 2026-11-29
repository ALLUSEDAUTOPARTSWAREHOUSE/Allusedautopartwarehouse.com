import { notFound, redirect } from 'next/navigation'
import { getStaffSession } from '@/lib/staff-auth'
import { PortalProductDetail } from '@/components/knowledge/portal-catalog'
import { AssistantPanel } from '@/components/admin/assistant-panel'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Product record | AUAPW Staff', robots: { index: false, follow: false } }

export default async function StaffProductPage({ params }: { params: Promise<{ brand: string; slug: string }> }) {
  const staff = await getStaffSession()
  if (!staff) redirect('/staff/login')
  const { brand, slug } = await params
  if (!/^[a-z0-9-]{1,60}$/.test(brand) || !/^[a-z0-9-]{1,500}$/i.test(slug)) notFound()
  if (staff.accessLevel === 'all') redirect(`/admin/products/${encodeURIComponent(brand)}/${encodeURIComponent(slug)}`)
  return <main className="mx-auto max-w-7xl space-y-8 px-5 py-10">
    <PortalProductDetail key={`${brand}/${slug}`} brand={brand} slug={slug} />
    <section id="product-ai" className="scroll-mt-6" aria-label="Exact product AI assistant"><AssistantPanel staffRole={staff.role} layout="full" contextPrompt={`Retrieve the exact current published product with brand ${brand} and slug ${slug}. Its internal record is /staff/catalog/${brand}/${slug}. Explain only its recorded price, availability, quantity, condition, description and vehicle details. Search relevant published guidance and list the information needed to verify fitment or answer the customer's objection. Cite sources and clearly mark unknowns. Ask me for the customer's vehicle or question before suggesting a next step.`} /></section>
  </main>
}
