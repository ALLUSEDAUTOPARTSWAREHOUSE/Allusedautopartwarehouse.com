import Link from 'next/link'
import { notFound } from 'next/navigation'
import { listPublishedContentPages } from '@/lib/content-studio'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Parts guides & fitment FAQs | AUAPW', description: 'Review published AUAPW parts checklists, buying guides and fitment questions before requesting an exact unit.' }

export default async function PartsGuidesPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const value = (await searchParams).page || '1'
  if (!/^[1-9]\d{0,4}$/.test(value) || Number(value) > 10000) notFound()
  const page = Number(value), result = await listPublishedContentPages(page)
  return <main className="mx-auto max-w-6xl space-y-8 px-5 py-12 sm:px-8"><header><p className="text-xs font-semibold uppercase tracking-wider text-primary">AUAPW · Parts guidance</p><h1 className="mt-3 text-3xl font-bold">Parts guides & fitment FAQs</h1><p className="mt-4 max-w-3xl text-muted-foreground">Prepare your enquiry with vehicle details, unit checks and questions for your installer. Each guide is published by the AUAPW team; confirm the exact part and current written terms before ordering.</p></header>{result.pages.length ? <div className="grid gap-5 md:grid-cols-2">{result.pages.map(item => <article key={item.slug} className="rounded-xl border border-border bg-card p-6"><h2 className="text-xl font-semibold"><Link href={`/parts-guides/${item.slug}`} className="hover:underline">{item.title}</Link></h2><p className="mt-3 text-sm leading-7 text-muted-foreground">{item.description}</p><Link href={`/parts-guides/${item.slug}`} className="mt-4 inline-block text-sm font-medium text-primary underline">Read guide</Link></article>)}</div> : <p className="rounded-xl border border-dashed border-border p-8">No published guides are available on this page. <Link href="/quote" className="text-primary underline">Request help with an exact part.</Link></p>}<nav aria-label="Parts guide pages" className="flex items-center justify-between gap-4">{page > 1 ? <Link href={`/parts-guides?page=${page - 1}`} className="text-primary underline">Previous page</Link> : <span />}<span className="text-sm text-muted-foreground">Page {page}</span>{result.hasMore ? <Link href={`/parts-guides?page=${page + 1}`} className="text-primary underline">Next page</Link> : <span />}</nav></main>
}
