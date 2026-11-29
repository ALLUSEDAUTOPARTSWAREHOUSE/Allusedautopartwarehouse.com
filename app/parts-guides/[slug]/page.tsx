import Link from 'next/link'
import { cache } from 'react'
import { notFound } from 'next/navigation'
import { getPublishedContentPage } from '@/lib/content-studio'
import { PHONE_DISPLAY, PHONE_HREF } from '@/lib/site-policy'

export const dynamic = 'force-dynamic'
const readPage = cache(getPublishedContentPage)
export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params, page = await readPage(slug)
  return page ? { title: `${page.seoTitle} | AUAPW`, description: page.seoDescription } : { title: 'Parts guide | AUAPW', robots: { index: false, follow: false } }
}
export default async function PartsGuidePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params, page = await readPage(slug)
  if (!page) notFound()
  return <main className="mx-auto max-w-4xl space-y-8 px-5 py-12 sm:px-8"><header><Link href="/brands" className="text-sm text-primary underline">Browse AUAPW parts</Link><p className="mt-6 text-xs font-semibold uppercase tracking-wider text-muted-foreground">AUAPW · Parts guidance</p><h1 className="mt-3 text-3xl font-bold sm:text-4xl">{page.title}</h1><p className="mt-4 text-base leading-7 text-muted-foreground">{page.seoDescription}</p></header><article className="space-y-6">{page.body.split('\n\n').map((section, index) => { const [heading, ...lines] = section.split('\n'); return <section key={index} className="rounded-xl border border-border bg-card p-6"><h2 className="text-xl font-semibold">{heading}</h2><p className="mt-3 whitespace-pre-line text-sm leading-7 text-muted-foreground">{lines.join('\n')}</p></section> })}</article><section className="space-y-4"><h2 className="text-2xl font-semibold">Frequently asked questions</h2>{page.faqs.map(item => <details key={item.question} className="rounded-xl border border-border bg-card p-5"><summary className="cursor-pointer font-semibold">{item.question}</summary><p className="mt-3 text-sm leading-7 text-muted-foreground">{item.answer}</p></details>)}</section><footer className="rounded-xl border border-border bg-muted p-6"><h2 className="text-lg font-semibold">Check the exact part with AUAPW</h2><p className="mt-2 text-sm leading-6 text-muted-foreground">Have your vehicle details and part number ready. Confirm unit-specific fitment, price, condition, written warranty and delivery before ordering.</p><a href={PHONE_HREF} className="mt-4 inline-block rounded-lg bg-primary px-4 py-2 font-semibold text-primary-foreground">Call {PHONE_DISPLAY}</a></footer></main>
}
