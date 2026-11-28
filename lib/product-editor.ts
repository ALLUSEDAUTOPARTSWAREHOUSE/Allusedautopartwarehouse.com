import 'server-only'
import { createHash, randomUUID } from 'node:crypto'
import type { Pool, PoolClient } from 'pg'
import { pool } from '@/lib/db'
import { getAdminSession, type AdminSession } from '@/lib/admin-auth'
import { getStaffSession } from '@/lib/staff-auth'
import { BRAND_DIRECTORY, getProductDisplayImage, resolveBrandPartImage, type BrandProduct } from '@/lib/brand-catalog'
import { isStorefrontProduct } from '@/lib/catalog-reset-policy'
import { isProductImageUrl, productEditorMutationSchema, productEditorTargetSchema, type ProductEditorDocument, type ProductEditorTarget, type ProductEditorValues } from '@/lib/product-editor-policy'

type Row = Record<string, unknown>
type Queryable = Pick<PoolClient, 'query'>
type Actor = { id: string; email: string; name: string; role: string; source: 'owner' | 'staff'; sessionVersion: number }
type State = { target: ProductEditorTarget; manual: Row | null; listing: Row | null; override: Row | null; link: Row | null; draft: Row | null; key: string }
type Dependencies = { database: Pick<Pool, 'query' | 'connect'>; session: () => Promise<AdminSession | null> }
export class ProductEditorError extends Error {
  constructor(message: string, readonly status = 400, readonly code = 'INVALID_PRODUCT') { super(message); this.name = 'ProductEditorError' }
}
const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex')
const iso = (value: unknown) => value instanceof Date ? value.toISOString() : String(value ?? '')
const text = (value: unknown, limit: number) => typeof value === 'string' ? value.slice(0, limit) : ''
const number = (value: unknown): number | null => value === null || value === undefined || value === '' || !Number.isFinite(Number(value)) ? null : Number(value)
function json<T>(value: unknown, fallback: T): T {
  if (typeof value === 'string') { try { return JSON.parse(value) as T } catch { return fallback } }
  return value && typeof value === 'object' ? value as T : fallback
}
function images(value: unknown, primary?: unknown) {
  const input = json<unknown>(value, []), valid = Array.isArray(input) ? input.filter((item): item is string => typeof item === 'string' && isProductImageUrl(item)) : []
  return [...new Set([...(typeof primary === 'string' && isProductImageUrl(primary) ? [primary] : []), ...valid])].slice(0, 8)
}
function storageError(error: unknown): never {
  if (error instanceof ProductEditorError) throw error
  const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : ''
  if (['42P01', '42703'].includes(code)) throw new ProductEditorError('Product editor storage is not ready. Ask an administrator to apply the reviewed product-editor migration.', 503, 'PRODUCT_STORAGE_UNAVAILABLE')
  if (['40001', '40P01'].includes(code)) throw new ProductEditorError('Another catalog operation changed this product during the save. Refresh and review the current version.', 409, 'PRODUCT_STALE')
  if (code === '23505') throw new ProductEditorError('This product identity was saved by another request. Refresh and review the latest product.', 409, 'PRODUCT_CONFLICT')
  throw new ProductEditorError('The product result could not be confirmed. Refresh before retrying the same saved request.', 503, 'PRODUCT_UNAVAILABLE')
}
const knownBrand = (brand: string) => BRAND_DIRECTORY.some(item => item.slug === brand)

export function createProductEditorService(deps: Dependencies) {
  const database = deps.database
  async function actor(): Promise<Actor> {
    const session = await deps.session()
    if (!session) throw new ProductEditorError('Sign in with full administrator access to edit products.', 401, 'UNAUTHORIZED')
    if (!Number.isSafeInteger(session.sessionVersion) || (session.sessionVersion ?? -1) < 0) throw new ProductEditorError('Your administrator credential version could not be verified. Sign in again.', 401, 'UNAUTHORIZED')
    if (session.source === 'staff') {
      if (!session.staffId || !session.staffRole) throw new ProductEditorError('Your individual administrator identity could not be verified.', 401, 'UNAUTHORIZED')
      return { id: session.staffId, email: session.email, name: session.name || session.email, role: session.staffRole, source: 'staff', sessionVersion: session.sessionVersion! }
    }
    return { id: `admin:${session.email.toLowerCase()}`, email: session.email, name: session.name || session.email, role: 'admin', source: 'owner', sessionVersion: session.sessionVersion! }
  }
  async function lockActor(client: Queryable, person: Actor) {
    if (person.source === 'owner') {
      const current = (await client.query('SELECT session_version FROM public.admin_security_settings WHERE id=1 FOR SHARE')).rows[0]
      if (!current || Number(current.session_version) !== person.sessionVersion) throw new ProductEditorError('Owner credentials changed while this request was waiting. Sign in again.', 401, 'ACCESS_CHANGED')
      return
    }
    const { rows } = await client.query(`SELECT s.email,s.name,s.role,s.status,coalesce(to_jsonb(s)->>'access_level','limited') AS access_level,c.session_version
      FROM public.staff_members s JOIN public.staff_credentials c ON c.staff_id=s.id WHERE s.id=$1 FOR SHARE OF s,c`, [person.id])
    const member = rows[0]
    if (!member || member.email !== person.email || member.role !== person.role || member.status !== 'active' || member.access_level !== 'all' || Number(member.session_version) !== person.sessionVersion) throw new ProductEditorError('Your administrator access changed. Sign in again.', 401, 'ACCESS_CHANGED')
    person.name = String(member.name || member.email)
  }
  async function load(client: Queryable, target: ProductEditorTarget, lock = false): Promise<State> {
    if (target.kind === 'catalog' && !knownBrand(target.brand)) throw new ProductEditorError('Choose a supported brand.', 404, 'PRODUCT_NOT_FOUND')
    const link = (target.kind === 'listing'
      ? await client.query('SELECT listing_id,brand,slug,created_at FROM public.product_publication_links WHERE listing_id=$1', [target.id])
      : await client.query('SELECT listing_id,brand,slug,created_at FROM public.product_publication_links WHERE brand=$1 AND slug=$2', [target.brand, target.slug])).rows[0] || null
    const listingId = target.kind === 'listing' ? target.id : link?.listing_id
    const listing = listingId ? (await client.query(`SELECT id,sku,title,description,category,price,quantity,images,condition,status,"updatedAt" AS updated_at,
      specifications->>'model' AS model,specifications->>'year' AS year FROM public.listings WHERE id=$1${lock ? ' FOR UPDATE' : ''}`, [listingId])).rows[0] || null : null
    if (target.kind === 'listing' && !listing) throw new ProductEditorError('This inventory product no longer exists.', 404, 'PRODUCT_NOT_FOUND')
    const brand = target.kind === 'catalog' ? target.brand : link?.brand, slug = target.kind === 'catalog' ? target.slug : link?.slug
    const manual = brand && slug ? (await client.query(`SELECT id,brand,slug,name,description,price,image_url,category,model,year,source,gallery,availability,quantity,condition,publication_state,published_at,updated_at
      FROM public.manual_products WHERE brand=$1 AND slug=$2${lock ? ' FOR UPDATE' : ''}`, [brand, slug])).rows[0] || null : null
    if (target.kind === 'catalog' && !manual && !listing) throw new ProductEditorError('This catalog product no longer exists.', 404, 'PRODUCT_NOT_FOUND')
    const override = brand && slug ? (await client.query(`SELECT brand,slug,title,description,price,image_url,availability,hidden,exclude_from_feed,updated_at FROM public.product_overrides WHERE brand=$1 AND slug=$2${lock ? ' FOR UPDATE' : ''}`, [brand, slug])).rows[0] || null : null
    const key = listingId ? `listing:${listingId}` : `catalog:${brand}/${slug}`
    const draft = (await client.query('SELECT values_json,revision,actor_id,updated_at FROM public.product_editor_drafts WHERE target_key=$1', [key])).rows[0] || null
    return { target, manual, listing, override, link, key, draft }
  }
  function document(state: State): ProductEditorDocument {
    const { target, manual, listing, override, link } = state, source = manual || listing!
    const rawPrice = number(override?.price ?? source.price), quantity = number(source.quantity)
    const availability = text(override?.availability || manual?.availability, 30)
    const values: ProductEditorValues = {
      title: text(override?.title || manual?.name || listing?.title, 2000), description: text(override?.description ?? source.description, 8000),
      price: rawPrice !== null && rawPrice > 0 ? rawPrice : null,
      images: images(manual?.gallery ?? listing?.images, override?.image_url || manual?.image_url),
      category: text(source.category, 100) || 'engine', model: text(source.model, 160), year: text(source.year, 80),
      availability: availability === 'out_of_stock' || availability === 'backorder' ? availability : quantity === 0 || (!manual && listing?.status !== 'active') ? 'out_of_stock' : 'in_stock',
      quantity: quantity !== null && Number.isInteger(quantity) && quantity >= 0 ? quantity : null,
      condition: text(source.condition, 80) || 'used', brand: String(manual?.brand || link?.brand || (target.kind === 'catalog' ? target.brand : '')),
      excludeFromFeed: Boolean(override?.exclude_from_feed),
    }
    const slug = String(manual?.slug || link?.slug || (target.kind === 'catalog' ? target.slug : `listing-${hash(target.id).slice(0, 16)}`))
    const published = Boolean(manual && !override?.hidden && isStorefrontProduct({ source: String(manual.source), updatedAt: iso(manual.updated_at), publicationState: String(manual.publication_state || 'legacy') }))
    const product: BrandProduct = { id: slug, canonicalSlug: slug, slug, name: values.title, price: values.price || 0, imageUrl: values.images[0], images: values.images, category: values.category, partNumber: String(listing?.sku || `MANUAL-${slug}`), mpn: String(listing?.sku || `MANUAL-${slug}`), model: values.model, year: values.year }
    const image = getProductDisplayImage(values.brand, product)
    const warnings: string[] = []
    if (!manual && listing) warnings.push('This inventory item has no published catalog record. Choose its brand and publish to create the exact storefront URL.')
    if (manual && !published) warnings.push('This product is not public. Saving a draft does not publish it.')
    if (values.price === null) warnings.push('No selling price is set. Catalog products without a price use the existing quote-only flow.')
    if (values.quantity === null) warnings.push('Stock quantity is unspecified. Availability is the saved status, not a live warehouse reservation.')
    if (image.illustrative && !values.images.length) warnings.push('The current image is illustrative. Add a public product image URL to replace it.')
    if (manual && listing && (text(listing.title, 150) !== text(manual.name, 150) || number(listing.price) !== number(manual.price) || number(listing.quantity) !== number(manual.quantity))) warnings.push('The internal inventory row differs from the published catalog. This editor shows catalog values; publishing synchronizes both records.')
    return {
      target, version: hash(state), values, draft: state.draft ? json<ProductEditorValues | null>(state.draft.values_json, null) : null,
      publication: { published, publicPath: manual || link ? `/brands/${values.brand}/${slug}` : null, source: listing ? 'Inventory listing linked to the shared storefront catalog' : manual?.source === 'upload' ? 'Uploaded product in the shared storefront catalog' : 'Manually entered product in the shared storefront catalog' },
      brandOptions: BRAND_DIRECTORY.map(({ slug, label }) => ({ slug, label })), image: { ...image, fallbackSrc: resolveBrandPartImage(product) }, warnings,
    }
  }
  async function getProductEditor(raw: unknown) {
    await actor()
    const parsed = productEditorTargetSchema.safeParse(raw)
    if (!parsed.success) throw new ProductEditorError('Choose a valid inventory or catalog product.')
    try { return document(await load(database, parsed.data)) } catch (error) { return storageError(error) }
  }
  async function mutateProductEditor(raw: unknown) {
    const person = await actor(), parsed = productEditorMutationSchema.safeParse(raw)
    if (!parsed.success) throw new ProductEditorError(parsed.error.issues[0]?.message || 'Review the product values and saved version.')
    const input = parsed.data, payloadHash = hash(input)
    let client: PoolClient | undefined, committing = false, failed = true
    try {
      client = await database.connect(); await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ')
      // Short catalog writes share one lock so catalog/listing aliases cannot create competing links.
      // No network work is performed while this transaction is open.
      await client.query('SELECT pg_advisory_xact_lock(815231, 1)')
      // Recheck after waiting. Reuse this client; a session helper here would
      // borrow another pooled connection while the catalog lock is held.
      await lockActor(client, person)
      const previous = (await client.query('SELECT actor_id,payload_hash,response_json FROM public.product_editor_events WHERE id=$1', [input.requestId])).rows[0]
      if (previous) {
        if (previous.actor_id !== person.id || previous.payload_hash !== payloadHash) throw new ProductEditorError('This request ID was already used for a different product action.', 409, 'REQUEST_CONFLICT')
        await client.query('COMMIT'); failed = false
        return { ...json<{ document: ProductEditorDocument; message: string }>(previous.response_json, {} as never), duplicate: true }
      }
      const state = await load(client, input.target, true), before = document(state)
      if (before.version !== input.expectedVersion) throw new ProductEditorError('This product changed after you opened it. Refresh and review the latest version before saving.', 409, 'PRODUCT_STALE')
      const values = input.values || before.values
      if (values.brand && !knownBrand(values.brand)) throw new ProductEditorError('Choose a supported brand.')
      if ((state.manual || state.link || input.target.kind === 'catalog') && values.brand !== before.values.brand) throw new ProductEditorError('The published brand identity is fixed. Keep the current brand for this product.')
      if (input.intent === 'save_draft') {
        await client.query(`INSERT INTO public.product_editor_drafts(target_key,values_json,revision,actor_id,updated_at) VALUES($1,$2::jsonb,$3,$4,NOW())
          ON CONFLICT(target_key) DO UPDATE SET values_json=EXCLUDED.values_json,revision=EXCLUDED.revision,actor_id=EXCLUDED.actor_id,updated_at=NOW()`, [state.key, JSON.stringify(values), randomUUID(), person.id])
      } else if (input.intent === 'publish') {
        if (!knownBrand(values.brand)) throw new ProductEditorError('Choose the supported brand explicitly before publishing this inventory item.')
        if (state.listing && (values.price === null || values.quantity === null)) throw new ProductEditorError('Inventory publication requires a selling price and stock quantity. You can save incomplete values as a draft.')
        const slug = String(state.manual?.slug || state.link?.slug || (input.target.kind === 'catalog' ? input.target.slug : `inventory-${hash(input.target.id).slice(0, 24)}`))
        if (!state.manual) {
          await client.query(`INSERT INTO public.manual_products(brand,slug,name,description,price,image_url,category,model,year,source,gallery,availability,quantity,condition,publication_state,published_at,updated_at)
            VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,'manual',$10::jsonb,$11,$12,$13,'published',NOW(),NOW())`,
          [values.brand, slug, values.title, values.description, values.price, values.images[0] || null, values.category, values.model, values.year, JSON.stringify(values.images), values.availability, values.quantity, values.condition])
        } else {
          await client.query(`UPDATE public.manual_products SET name=$3,description=$4,price=$5,image_url=$6,category=$7,model=$8,year=$9,gallery=$10::jsonb,availability=$11,quantity=$12,condition=$13,publication_state='published',published_at=NOW(),updated_at=NOW() WHERE brand=$1 AND slug=$2`,
          [values.brand, slug, values.title, values.description, values.price, values.images[0] || null, values.category, values.model, values.year, JSON.stringify(values.images), values.availability, values.quantity, values.condition])
        }
        await client.query(`INSERT INTO public.product_overrides(brand,slug,title,description,price,image_url,availability,hidden,exclude_from_feed,updated_at)
          VALUES($1,$2,$3,$4,$5,$6,$7,false,$8,NOW()) ON CONFLICT(brand,slug) DO UPDATE SET title=EXCLUDED.title,description=EXCLUDED.description,price=EXCLUDED.price,image_url=EXCLUDED.image_url,availability=EXCLUDED.availability,hidden=false,exclude_from_feed=EXCLUDED.exclude_from_feed,updated_at=NOW()`,
        [values.brand, slug, values.title, values.description, values.price, values.images[0] || null, values.availability, values.excludeFromFeed])
        if (state.listing) {
          await client.query(`UPDATE public.listings SET title=$2,description=$3,category=$4,price=$5,quantity=$6,images=$7::json,condition=$8,status=$9,
            specifications=((CASE WHEN jsonb_typeof(specifications::jsonb)='object' THEN specifications::jsonb ELSE '{}'::jsonb END) || $10::jsonb)::json,"updatedAt"=NOW() WHERE id=$1`,
          [state.listing.id, values.title, values.description, values.category, values.price, values.quantity, JSON.stringify(values.images), values.condition, values.availability === 'in_stock' ? 'active' : 'inactive', JSON.stringify({ model: values.model, year: values.year, make: values.brand })])
          if (!state.link) await client.query('INSERT INTO public.product_publication_links(listing_id,brand,slug) VALUES($1,$2,$3)', [state.listing.id, values.brand, slug])
        }
        await client.query('DELETE FROM public.product_editor_drafts WHERE target_key=$1', [state.key])
      } else {
        if (!state.manual) throw new ProductEditorError('This item has no published catalog record to unpublish.', 409)
        await client.query("UPDATE public.manual_products SET publication_state='unpublished',published_at=NULL,updated_at=NOW() WHERE brand=$1 AND slug=$2", [state.manual.brand, state.manual.slug])
        await client.query(`INSERT INTO public.product_overrides(brand,slug,hidden,exclude_from_feed,updated_at) VALUES($1,$2,true,true,NOW())
          ON CONFLICT(brand,slug) DO UPDATE SET hidden=true,exclude_from_feed=true,updated_at=NOW()`, [state.manual.brand, state.manual.slug])
        if (state.listing) await client.query('UPDATE public.listings SET status=\'inactive\',"updatedAt"=NOW() WHERE id=$1', [state.listing.id])
      }
      const next = document(await load(client, input.target)), message = input.intent === 'save_draft' ? 'Draft saved. The storefront is unchanged.' : input.intent === 'publish' ? 'Published to the shared storefront catalog.' : 'Unpublished. The product is hidden from the storefront and feed.'
      const result = { document: next, message }
      const changed = Object.keys(values).filter(key => JSON.stringify(values[key as keyof ProductEditorValues]) !== JSON.stringify(before.values[key as keyof ProductEditorValues]))
      if (input.intent !== 'save_draft') changed.push('publication')
      await client.query(`INSERT INTO public.product_editor_events(id,target_key,actor_id,actor_email,actor_name,actor_role,intent,payload_hash,previous_version,next_version,changed_fields,response_json)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,$12::jsonb)`, [input.requestId, state.key, person.id, person.email, person.name, person.role, input.intent, payloadHash, before.version, next.version, JSON.stringify(changed), JSON.stringify(result)])
      committing = true; await client.query('COMMIT'); failed = false
      return result
    } catch (error) {
      if (client) await client.query('ROLLBACK').catch(() => undefined)
      const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : ''
      if (committing && !['40001', '40P01'].includes(code)) throw new ProductEditorError('The save acknowledgment was lost. Refresh the product before retrying the same saved request.', 503, 'PRODUCT_SAVE_UNCERTAIN')
      return storageError(error)
    } finally { client?.release(failed) }
  }
  return { getProductEditor, mutateProductEditor }
}

export const { getProductEditor, mutateProductEditor } = createProductEditorService({ database: pool, session: async () => {
  const session = await getAdminSession()
  if (session?.source !== 'staff') return session
  // Capture the verified individual version before opening the write transaction.
  const staff = await getStaffSession()
  if (!staff || staff.id !== session.staffId || staff.email !== session.email || staff.role !== session.staffRole || staff.accessLevel !== 'all') return null
  return { ...session, sessionVersion: staff.sessionVersion }
} })
