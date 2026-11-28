import { isStorefrontProduct } from "@/lib/catalog-reset-policy"
import "server-only"
import { read, utils } from "xlsx"
import { pool } from "@/lib/db"
import { setManualOverlay, type BrandProduct } from "@/lib/brand-catalog"

export interface ManualProduct {
  id: number
  brand: string
  slug: string
  name: string
  description: string | null
  price: number | null
  imageUrl: string | null
  category: string | null
  model: string | null
  year: string | null
  source: "manual" | "upload"
  images?: string[]
  availability?: string
  quantity?: number | null
  condition?: string
  publicationState?: string
  createdAt: string
  updatedAt: string
}

interface ManualProductRow {
  id: number
  brand: string
  slug: string
  name: string
  description: string | null
  price: string | null
  image_url: string | null
  category: string | null
  model: string | null
  year: string | null
  source: string
  gallery?: unknown
  availability?: string | null
  quantity?: number | null
  condition?: string | null
  publication_state?: string
  created_at: Date
  updated_at: Date
}

function mapRow(r: ManualProductRow): ManualProduct {
  return {
    id: r.id,
    brand: r.brand,
    slug: r.slug,
    name: r.name,
    description: r.description,
    price: r.price === null ? null : Number(r.price),
    imageUrl: r.image_url,
    category: r.category,
    model: r.model,
    year: r.year,
    source: r.source === "upload" ? "upload" : "manual",
    images: Array.isArray(r.gallery) ? r.gallery.filter((image): image is string => typeof image === 'string').slice(0, 8) : [],
    availability: r.availability || undefined,
    quantity: r.quantity ?? null,
    condition: r.condition || undefined,
    publicationState: r.publication_state || 'legacy',
    createdAt: r.created_at.toISOString(),
    updatedAt: r.updated_at.toISOString(),
  }
}

export function toBrandProduct(p: Pick<ManualProduct, "slug" | "name" | "price" | "imageUrl" | "category" | "model" | "year" | "description" | "images" | "availability" | "quantity" | "condition">): BrandProduct {
  const price = p.price ?? 0
  return {
    id: `manual-${p.slug}`,
    name: p.name,
    slug: p.slug,
    canonicalSlug: p.slug,
    price,
    imageUrl: p.imageUrl ?? undefined,
    images: p.images,
    availability: p.quantity === 0 ? 'out_of_stock' : p.availability,
    stockQuantity: p.quantity ?? undefined,
    condition: p.condition,
    category: p.category || "engine",
    partNumber: `MANUAL-${p.slug}`,
    mpn: `MANUAL-${p.slug}`,
    description: p.description ?? undefined,
    model: p.model || "",
    year: p.year || "",
    salesMode: price > 0 ? "buy_now" : "quote",
  }
}

/** Checkout reads the source and override in one SQL snapshot, including a concurrent publish/unpublish. */
export async function getLiveManualProduct(brand: string, slug: string): Promise<BrandProduct | null> {
  const { rows } = await pool.query<ManualProductRow & { override_title: string | null; override_description: string | null; override_price: string | null; override_image: string | null; override_availability: string | null; hidden: boolean }>(
    `SELECT m.*,o.title AS override_title,o.description AS override_description,o.price AS override_price,o.image_url AS override_image,o.availability AS override_availability,COALESCE(o.hidden,false) AS hidden
     FROM manual_products m LEFT JOIN product_overrides o ON o.brand=m.brand AND o.slug=m.slug WHERE m.brand=$1 AND m.slug=$2`, [brand, slug],
  )
  const row = rows[0]
  if (!row) return null
  const manual = mapRow(row)
  if (row.hidden || !isStorefrontProduct(manual)) return null
  return toBrandProduct({ ...manual, name: row.override_title || manual.name, description: row.override_description || manual.description,
    price: row.override_price === null || row.override_price === undefined ? manual.price : Number(row.override_price), imageUrl: row.override_image || manual.imageUrl,
    availability: row.override_availability || manual.availability,
  })
}

export function slugifyName(name: string): string {
  return name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80)
}

async function uniqueSlug(brand: string, base: string): Promise<string> {
  const safeBase = base || "part"
  let slug = safeBase
  let n = 2
  while (true) {
    const { rows } = await pool.query("SELECT 1 FROM manual_products WHERE brand = $1 AND slug = $2", [brand, slug])
    if (rows.length === 0) return slug
    slug = `${safeBase}-${n++}`
  }
}

export async function listManualProducts(brand?: string): Promise<ManualProduct[]> {
  const { rows } = brand
    ? await pool.query<ManualProductRow>(
        "SELECT * FROM manual_products WHERE brand = $1 ORDER BY created_at DESC",
        [brand],
      )
    : await pool.query<ManualProductRow>("SELECT * FROM manual_products ORDER BY created_at DESC")
  return rows.map(mapRow)
}

/** Bounded admin-only listing; storefront overlay retains its full data load. */
export async function listManualProductsPage(brand: string | undefined, page: number) {
  const limit = 50
  const offset = (Math.max(1, page) - 1) * limit
  const { rows } = await pool.query<ManualProductRow>(
    "SELECT * FROM manual_products WHERE ($1::text IS NULL OR brand = $1) ORDER BY created_at DESC, id DESC LIMIT $2 OFFSET $3",
    [brand ?? null, limit + 1, offset],
  )
  return { products: rows.slice(0, limit).map(mapRow), hasMore: rows.length > limit }
}

export interface ManualProductInput {
  name: string
  description: string | null
  price: number | null
  imageUrl: string | null
  category: string | null
  model: string | null
  year: string | null
}

export async function createManualProduct(brand: string, input: ManualProductInput): Promise<ManualProduct> {
  const slug = await uniqueSlug(brand, slugifyName(input.name))
  const { rows } = await pool.query<ManualProductRow>(
    `INSERT INTO manual_products (brand, slug, name, description, price, image_url, category, model, year, source)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'manual')
     RETURNING *`,
    [brand, slug, input.name, input.description, input.price, input.imageUrl, input.category, input.model, input.year],
  )
  return mapRow(rows[0])
}

export async function deleteManualProduct(brand: string, slug: string): Promise<void> {
  await removeManualProducts(brand, [slug])
}

/** Preserve a recoverable hide marker when an uploaded replacement is removed. */
export async function removeManualProducts(brand: string, slugs: string[] | null): Promise<number> {
  const client = await pool.connect()
  try {
    await client.query("BEGIN")
    const removed = await client.query<{ slug: string }>(
      "DELETE FROM manual_products WHERE brand = $1 AND ($2::text[] IS NULL OR slug = ANY($2::text[])) RETURNING slug", [brand, slugs],
    )
    for (const row of removed.rows) {
      await client.query(
        `INSERT INTO product_overrides (brand, slug, hidden, exclude_from_feed, updated_at)
         VALUES ($1, $2, true, true, now())
         ON CONFLICT (brand, slug) DO UPDATE SET hidden = true, exclude_from_feed = true, updated_at = now()`,
        [brand, row.slug],
      )
    }
    await client.query("COMMIT")
    return removed.rows.length
  } catch (error) {
    await client.query("ROLLBACK")
    throw error
  } finally { client.release() }
}

/** Reads the admin-provided workbook and upserts every row as a manual product for `brand`. */
export async function importProductSheet(brand: string, buffer: Buffer, mode: "all" | "prices" | "images" = "all", dryRun = false): Promise<{ inserted: number; skipped: number; missingPrices: number }> {
  let wb
  try { wb = read(buffer, { type: "buffer" }) } catch {
    throw new Error("INVALID_WORKBOOK")
  }
  const candidates = [wb.SheetNames.find((n: string) => n.toLowerCase() === brand.toLowerCase()), "Products", ...wb.SheetNames]
  const sheetName = candidates.find((n: string | undefined) => n && wb.Sheets[n] &&
    utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[n]).some((r: Record<string, unknown>) => "name" in r || "Name" in r || "Product Name" in r))
  if (!sheetName) throw new Error("NO_PRODUCT_SHEET")
  const rows = utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[sheetName])
  if (!rows.length) return { inserted: 0, skipped: 0, missingPrices: 0 }
  // Validate the entire workbook before opening a write transaction.
  const normalizeBrand = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, "")
  const identities = new Set<string>()
  for (const row of rows) {
    const rowBrand = String(row["brand"] ?? row["Brand"] ?? "").trim()
    if (rowBrand && normalizeBrand(rowBrand) !== normalizeBrand(brand)) throw new Error("BRAND_MISMATCH")
    const name = String(row["name"] ?? row["Product Name"] ?? row["Name"] ?? "").trim()
    if (!name) continue
    const url = String(row["product_url"] ?? row["Product URL"] ?? "")
    const identity = url.match(/\/products\/([a-z0-9-]+)\/?$/i)?.[1] || slugifyName(name)
    if (identities.has(identity)) throw new Error("DUPLICATE_PRODUCTS")
    identities.add(identity)
  }


  let inserted = 0
  let skipped = 0
  let missingPrices = 0
  const client = await pool.connect()
  try {
    await client.query("BEGIN")
    for (const r of rows) {
      const name = String(r["name"] ?? r["Product Name"] ?? r["Name"] ?? "").trim()
      if (!name) {
        skipped++
        continue
      }
      const rawPrice = r["price"] ?? r["Price ($)"] ?? r["Price"]
      const parsedPrice =
        typeof rawPrice === "number"
          ? rawPrice
          : Number(String(rawPrice ?? "").replace(/[$,\s]/g, ""))
      const price = Number.isFinite(parsedPrice) && parsedPrice > 0 ? Math.round(parsedPrice * 100) / 100 : null
      const category = String(r["category_id"] ?? r["Product Type"] ?? r["Category"] ?? "").toLowerCase().includes("transmission")
        ? "transmission"
        : "engine"
      const model = String(r["Model"] ?? "").trim() || null
      const year = String(r["Year"] ?? "").trim() || null
      const imageUrl = String(r["image_url"] ?? r["Image URL"] ?? "").trim() || null
      const description = String(r["description"] ?? r["Description"] ?? "").trim() || null
      const url = String(r["product_url"] ?? r["Product URL"] ?? "")
      const urlSlug = url.match(/\/products\/([a-z0-9-]+)\/?$/i)?.[1]
      const slug = urlSlug || slugifyName(name)
      if (!slug) { skipped++; continue }

      if (mode !== "all") {
        const exists = await client.query("SELECT 1 FROM manual_products WHERE brand = $1 AND slug = $2", [brand, slug])
        if (!exists.rows.length) { skipped++; continue }
      }
      if (!dryRun) await client.query(
        `INSERT INTO manual_products (brand, slug, name, description, price, image_url, category, model, year, source)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'upload')
         ON CONFLICT (brand, slug) DO UPDATE SET
           name = CASE WHEN $10 = 'all' THEN EXCLUDED.name ELSE manual_products.name END,
           description = CASE WHEN $10 = 'all' THEN EXCLUDED.description ELSE manual_products.description END,
           price = CASE WHEN $10 IN ('all', 'prices') THEN EXCLUDED.price ELSE manual_products.price END,
           image_url = CASE WHEN $10 IN ('all', 'images') THEN EXCLUDED.image_url ELSE manual_products.image_url END,
           category = CASE WHEN $10 = 'all' THEN EXCLUDED.category ELSE manual_products.category END,
           model = CASE WHEN $10 = 'all' THEN EXCLUDED.model ELSE manual_products.model END,
           year = CASE WHEN $10 = 'all' THEN EXCLUDED.year ELSE manual_products.year END, updated_at = now()`,
        [brand, slug, name, description, price, imageUrl, category, model, year, mode],
      )
      if (price === null && mode !== "images") missingPrices++
      inserted++
    }
    await client.query("COMMIT")
  } catch (error) {
    await client.query("ROLLBACK")
    throw error
  } finally {
    client.release()
  }
  return { inserted, skipped, missingPrices }
}

/** Loads this brand's manually-added products and layers them onto its sheet catalog for this request. */
export async function primeManualOverlay(brand: string): Promise<void> {
  try {
    const rows = await listManualProducts(brand)
    // Hide markers preserve source rows, so exclude them from listings and search too.
    const { rows: hiddenRows } = await pool.query<{ slug: string }>(
      "SELECT slug FROM product_overrides WHERE brand = $1 AND hidden = true",
      [brand],
    )
    const hidden = new Set(hiddenRows.map(row => row.slug))
    setManualOverlay(
      brand,
      rows
        .filter(row => isStorefrontProduct(row) && !hidden.has(row.slug))
        .map(toBrandProduct),
    )
  } catch (error) {
    setManualOverlay(brand, [])
    console.error("[manual-products] overlay priming failed:", (error as Error).message)
  }
}
