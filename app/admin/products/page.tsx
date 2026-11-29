import { CatalogCommandCenter } from '@/components/admin/catalog-command-center'
import { CATALOG_RESET_AT } from "@/lib/catalog-reset-policy"
import { CatalogHealthDashboard } from "@/components/admin/merchant/catalog-health-dashboard"
import { getBrandLogoUrl } from "@/lib/data"
import Link from "next/link"
import { redirect } from "next/navigation"
import { Search } from "lucide-react"
import { getAdminSession } from "@/lib/admin-auth"
import { BRAND_DIRECTORY, getBrandLabel, getBrandProductBySlug, getBrandProductUrl } from "@/lib/brand-catalog"
import {
  getFeedStats,
  ISSUE_LABELS,
  auditProduct,
  getEffectiveProduct,
  listRecentOverrides,
  searchProductsForAdmin,
  type IssueCode,
} from "@/lib/merchant"
import type { ProductFixCardProps } from "@/components/admin/merchant/product-fix-card"
import { FixPagesList } from "@/components/admin/merchant/fix-pages-list"
import { CatalogSyncPanel } from "@/components/admin/merchant/catalog-sync-panel"
import { listManualProductsPage } from "@/lib/manual-products"
import { getSalesMode } from "@/lib/catalog-fields"

export const dynamic = "force-dynamic"
export const maxDuration = 60
export const metadata = { title: "Products | AUAPW Admin", robots: { index: false } }

const inputClass = "rounded-md border border-border bg-card px-3 py-2 text-sm text-foreground"

export default async function AdminMerchantPage({
  searchParams,
}: {
  searchParams: Promise<{ brand?: string; q?: string; issue?: string | string[]; uploadsPage?: string }>
}) {
  if (!(await getAdminSession())) redirect("/admin/login")

  const params = await searchParams
  const brand = BRAND_DIRECTORY.find((b) => b.slug === params.brand)?.slug
  const rawIssues = Array.isArray(params.issue) ? params.issue : params.issue ? [params.issue] : []
  const issues = (Object.keys(ISSUE_LABELS) as IssueCode[]).filter((c) => rawIssues.includes(c))
  const q = params.q?.trim().slice(0, 100) || undefined
  const uploadsPage = Math.min(100000, Math.max(1, Number.parseInt(params.uploadsPage || '1', 10) || 1))
  const uploadPageUrl = (page: number) => {
    const query = new URLSearchParams()
    if (brand) query.set('brand', brand)
    if (q) query.set('q', q)
    issues.forEach(issue => query.append('issue', issue))
    query.set('uploadsPage', String(page))
    return `/admin/products?${query}#catalog-upload`
  }
  const searching = Boolean(brand || issues.length || q)

  const [recentOverrides, search, manualPage] = await Promise.all([
    listRecentOverrides(500),
    searching ? searchProductsForAdmin({ brand, q, issues, limit: 30 }) : null,
    listManualProductsPage(brand, uploadsPage),
  ])

  const manualProducts = manualPage.products
  const brandStats = await getFeedStats()
  const selectedStats = brandStats.find(item => item.slug === brand)

  const cards: ProductFixCardProps[] = search
    ? search.hits.map((h) => ({
        brand: h.brand,
        brandLabel: h.brandLabel,
        slug: h.slug,
        pagePath: h.effective.url.replace(/^https?:\/\/[^/]+/, ""),
        sheetName: h.sheet.name,
        sheetPrice: h.sheet.price,
        sheetDescription: h.sheet.description,
        imageUrl: h.effective.imageUrl,
        livePrice: h.effective.price,
        issues: h.issues.map((code) => ({ code, label: ISSUE_LABELS[code] })),
        override: h.override,
      }))
    : recentOverrides.slice(0, 30).flatMap((o) => {
        const product = getBrandProductBySlug(o.brand, o.slug)
        if (!product) return []
        const effective = getEffectiveProduct(o.brand, product, o)
        return [
          {
            brand: o.brand,
            brandLabel: getBrandLabel(o.brand),
            slug: o.slug,
            pagePath: getBrandProductUrl(o.brand, product),
            sheetName: product.name,
            sheetPrice: getSalesMode(product) === "buy_now" ? product.price : null,
            sheetDescription: product.description || "",
            imageUrl: effective.imageUrl,
            livePrice: effective.price,
            issues: auditProduct(effective).map((code) => ({ code, label: ISSUE_LABELS[code] })),
            override: o,
          },
        ]
      })

  return (
    <div className="mx-auto flex w-full max-w-[1600px] flex-col gap-8">
      <header>
        <h1 className="text-2xl font-bold text-foreground">Products</h1>
        <p className="text-sm text-muted-foreground">
          Upload spreadsheets and manage product prices, images and page content. Google feed monitoring is on its own dashboard.
        </p>
      </header>

      <CatalogCommandCenter />
      <CatalogHealthDashboard stats={brand ? brandStats.filter(item => item.slug === brand) : brandStats} checkedAt={new Date().toISOString()} />

      <section className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-5" aria-label="Catalog replacement mode">
        <h2 className="font-semibold">All brands: replacement uploads only</h2>
        <p className="mt-2 text-sm">Old bundled products and earlier uploads are preserved but no longer served by the brand catalog. Only spreadsheet records uploaded or re-imported after {CATALOG_RESET_AT} appear. Brands without replacement uploads are empty.</p>
        <p className="mt-2 text-sm">The uploaded/manual editor below also lists preserved records; its row count is not the live catalog count. Preview each brand sheet before saving. Large-file staging alone does not import products. Google account removal remains separate.</p>
      </section>
      <section aria-labelledby="brand-heading" className="space-y-3">
        <h2 id="brand-heading" className="text-xl font-semibold">Choose a brand</h2>
        <p className="text-sm text-muted-foreground">Tap a brand to open its product workspace. These controls affect admin navigation only.</p>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {BRAND_DIRECTORY.map(b => {
            const stats = brandStats.find(item => item.slug === b.slug)
            return <article key={b.slug} className={`rounded-xl border bg-card p-4 ${brand === b.slug ? "border-primary" : ""}`}>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <Link href={`/admin/products?brand=${b.slug}#fix-pages`} className="font-bold text-primary">{b.label}</Link>
                  <p className="mt-2 inline-block rounded-full bg-emerald-500/15 px-2 py-1 text-xs font-semibold text-emerald-800 dark:text-emerald-300">{stats ? `${(stats.total - stats.issues.hidden).toLocaleString()} visible parts` : 'Count unavailable'}</p>
                </div>
                {getBrandLogoUrl(b.label) && <img src={getBrandLogoUrl(b.label)!} alt={`${b.label} logo`} width={64} height={48} className="h-12 w-16 rounded-lg border bg-background object-contain p-2" loading="lazy" />}
              </div>
              <p className="mt-3 text-xs text-muted-foreground">Used engines · Transmissions</p>
              <dl className="my-3 space-y-2 text-xs">
                <div className="flex justify-between"><dt>All catalog records</dt><dd>{stats?.total.toLocaleString() ?? 'Unavailable'}</dd></div>
                <div className="flex justify-between"><dt>Visible website products</dt><dd>{stats ? (stats.total - stats.issues.hidden).toLocaleString() : 'Unavailable'}</dd></div>
                <div className="flex justify-between"><dt>Hidden products</dt><dd>{stats?.issues.hidden.toLocaleString() ?? 'Unavailable'}</dd></div>
                <div className="flex justify-between"><dt>Google feed eligible</dt><dd>{stats?.eligible.toLocaleString() ?? 'Unavailable'}</dd></div>
                <div className="flex justify-between"><dt>Missing prices</dt><dd>{stats?.issues.no_price.toLocaleString() ?? 'Unavailable'}</dd></div>
                <div><dt>Google published status</dt><dd className="text-muted-foreground">Account not connected</dd></div>
                <div><dt>Social / other platforms</dt><dd className="text-muted-foreground">Not connected</dd></div>
              </dl>
              <div className="flex flex-wrap gap-2 text-xs">
                <Link href={`/admin/products?brand=${b.slug}#catalog-upload`} className="rounded border px-2 py-1">Upload / update</Link>
                <Link href={`/admin/products?brand=${b.slug}#fix-pages`} className="rounded border px-2 py-1">Edit / visibility</Link>
              </div>
            </article>
          })}
        </div>
      </section>
      {brand && <section className="rounded-xl border-2 border-primary/30 bg-card p-5" aria-label="Selected brand workspace">
        <h2 className="text-2xl font-bold">{getBrandLabel(brand)} workspace</h2>
        <p className="mt-1 text-sm text-muted-foreground">{search?.total.toLocaleString() ?? 0} matching products. Use the editor below for prices, images, visibility and Google feed inclusion.</p>
        {selectedStats && <div className="my-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {[
            { label: 'Visible website products', value: selectedStats.total - selectedStats.issues.hidden },
            { label: 'Google feed eligible', value: selectedStats.eligible },
            { label: 'Missing prices', value: selectedStats.issues.no_price },
            { label: 'Hidden products', value: selectedStats.issues.hidden },
          ].map(metric => <div key={metric.label} className="rounded-xl border bg-background p-4"><p className="text-xs text-muted-foreground">{metric.label}</p><p className="mt-2 text-2xl font-bold">{metric.value.toLocaleString()}</p></div>)}
        </div>}
        <nav aria-label="Brand operations" className="my-4 flex flex-wrap gap-2">
          <Link href={`/admin/products?brand=${brand}#catalog-upload`} className="rounded-lg border px-3 py-2 text-sm">Upload / preview / save</Link>
          <Link href={`/admin/products?brand=${brand}&issue=no_price#fix-pages`} className="rounded-lg border px-3 py-2 text-sm">Review missing prices</Link>
          <Link href={`/admin/products?brand=${brand}&issue=hidden#fix-pages`} className="rounded-lg border px-3 py-2 text-sm">Review hidden products</Link>
          <Link href="/admin/merchant" className="rounded-lg border px-3 py-2 text-sm">Feed health</Link>
        </nav>
        <details className="my-4 rounded-lg border p-3"><summary className="cursor-pointer font-semibold">Import workflow and automation boundaries</summary>
          <ol className="mt-2 list-inside list-decimal space-y-1 text-sm"><li>Choose this brand and upload its spreadsheet.</li><li>Preview usable, skipped and missing-price rows.</li><li>Confirm saving the selected fields.</li><li>Saved changes refresh website/feed data; Google fetches separately.</li></ol>
          <p className="mt-2 text-xs text-muted-foreground">Full brand replacement, import history, undo and external channel publishing are not implemented. Current bulk controls cover uploaded/manual products only.</p>
        </details>
        <Link href="/admin/products" className="mt-2 inline-block text-sm text-primary underline">Back to all brands</Link>
      </section>}

      <div id="catalog-upload" className="scroll-mt-24">
      <nav aria-label="Uploaded product pages" className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border p-4">
        <p className="text-sm">Uploaded/manual records · page {uploadsPage} · up to 50 records. Bulk selection covers this page unless explicitly choosing all records for a brand.</p>
        {uploadsPage > 1 && <Link prefetch={false} href={uploadPageUrl(uploadsPage - 1)} className="rounded border px-3 py-2 text-sm">Previous</Link>}
        {manualPage.hasMore && <Link prefetch={false} href={uploadPageUrl(uploadsPage + 1)} className="rounded border px-3 py-2 text-sm">Next</Link>}
      </nav>
      <CatalogSyncPanel
        brands={(brand ? BRAND_DIRECTORY.filter(b => b.slug === brand) : BRAND_DIRECTORY).map((b) => ({ slug: b.slug, label: b.label }))}
        manualProducts={manualProducts.filter(p => !brand || p.brand === brand).map((p) => ({
          brand: p.brand,
          brandLabel: getBrandLabel(p.brand),
          slug: p.slug,
          name: p.name,
          price: p.price,
          imageUrl: p.imageUrl,
          category: p.category,
          source: p.source,
          publicationState: p.publicationState,
          pagePath: `/brands/${p.brand}/${p.slug}`,
          createdAt: p.createdAt,
        }))}
      />
      </div>

      <section id="fix-pages" aria-labelledby="fix-heading" className="flex scroll-mt-24 flex-col gap-4">
        <div>
          <h2 id="fix-heading" className="text-xl font-semibold text-foreground">
            {brand ? `${getBrandLabel(brand)} products — edit and filter` : "Change or fix pages"}
          </h2>
          <p className="text-sm text-muted-foreground">
            Search any product page, then override its title, description, price, image or availability. Leave a field
            blank to keep the original sheet value.
          </p>
        </div>

        <form action="/admin/products#fix-pages" className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end">
          <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
            Brand
            <select name="brand" defaultValue={brand ?? ""} className={inputClass}>
              <option value="">All brands</option>
              {BRAND_DIRECTORY.map((b) => (
                <option key={b.slug} value={b.slug}>
                  {b.label}
                </option>
              ))}
            </select>
          </label>
          <fieldset className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
            <legend className="mb-1">Issue (select any)</legend>
            <div className={`flex max-w-xs flex-wrap gap-x-3 gap-y-1 rounded-md border border-border bg-card px-3 py-2 font-normal text-foreground`}>
              {(Object.keys(ISSUE_LABELS) as IssueCode[]).map((code) => (
                <label key={code} className="inline-flex items-center gap-1.5 text-xs">
                  <input
                    type="checkbox"
                    name="issue"
                    value={code}
                    defaultChecked={issues.includes(code)}
                    className="h-3.5 w-3.5 accent-primary"
                  />
                  {ISSUE_LABELS[code]}
                </label>
              ))}
            </div>
          </fieldset>
          <label className="flex min-w-0 flex-1 flex-col gap-1 text-xs font-medium text-muted-foreground">
            Search
            <span className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2" aria-hidden="true" />
              <input
                name="q"
                defaultValue={q}
                placeholder="e.g. 2015 Camry, 2.5L, transmission…"
                className={`${inputClass} w-full pl-9`}
              />
            </span>
          </label>
          <button
            type="submit"
            className="rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:bg-primary/90"
          >
            Find pages
          </button>
        </form>

        <p className="text-sm text-muted-foreground" role="status">
          {search
            ? `${search.total.toLocaleString()} matching page${search.total === 1 ? "" : "s"}${search.total > cards.length ? ` — showing the first ${cards.length}, narrow the search to see more` : ""}.`
            : cards.length
              ? "Recently edited pages:"
              : "No pages edited yet. Search above to start fixing a page."}
        </p>

        <FixPagesList cards={cards} />
      </section>
    </div>
  )
}
