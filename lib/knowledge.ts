import 'server-only'
import { createHash, randomUUID } from 'node:crypto'
import type { Pool, PoolClient } from 'pg'
import { pool } from '@/lib/db'
import { getAdminSession, type AdminSession } from '@/lib/admin-auth'
import { getStaffSession, type StaffSession } from '@/lib/staff-auth'
import { BRAND_DIRECTORY } from '@/lib/brand-catalog'
import { KNOWLEDGE_STARTERS } from '@/lib/knowledge-starters'
import { PortalAccessError, requirePortalEmployee, verifyPortalEmployee, type PortalEmployee } from '@/lib/portal-employee'
import { inKnowledgeCollection, knowledgeHistorySchema, knowledgeMutationSchema, knowledgeSearchSchema, knowledgeValuesSchema, type KnowledgeAdminSearchResult, type KnowledgeArticle, type KnowledgeDocument, type KnowledgeHistoryResult, type KnowledgeMutationResult, type KnowledgeRevision, type KnowledgeSearchResult, type KnowledgeStarter, type KnowledgeValues } from '@/lib/knowledge-policy'

type Row = Record<string, unknown>
type Dependencies = { database: Pick<Pool, 'query' | 'connect'>; admin: () => Promise<AdminSession | null>; staff: () => Promise<StaffSession | null>; starters?: KnowledgeStarter[]; now?: () => Date }
export class KnowledgeError extends Error {
  constructor(message: string, readonly status = 400, readonly code = 'INVALID_KNOWLEDGE') { super(message); this.name = 'KnowledgeError' }
}
const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex')
const iso = (value: unknown) => value instanceof Date ? value.toISOString() : String(value ?? '')
const searchPattern = (value: string) => `%${value.replace(/[\\%_]/g, '\\$&')}%`
const knownBrand = (brand: string) => BRAND_DIRECTORY.some(item => item.slug === brand)
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i
const errorCode = (error: unknown) => error && typeof error === 'object' && 'code' in error ? String(error.code) : ''
function json(value: unknown): unknown { if (typeof value === 'string') { try { return JSON.parse(value) } catch { return null } } return value }
function values(value: unknown): KnowledgeValues {
  const parsed = knowledgeValuesSchema.safeParse(json(value))
  if (!parsed.success) throw new KnowledgeError('This saved knowledge record needs an administrator storage review.', 503, 'KNOWLEDGE_STORAGE_INVALID')
  return parsed.data
}
function failure(error: unknown): never {
  if (error instanceof KnowledgeError || error instanceof PortalAccessError) throw error
  const code = errorCode(error)
  if (['42P01', '42703'].includes(code)) throw new KnowledgeError('Knowledge storage is not ready. Apply the reviewed knowledge migration to manage articles.', 503, 'KNOWLEDGE_STORAGE_UNAVAILABLE')
  if (['40001', '40P01', '23505'].includes(code)) throw new KnowledgeError('This article changed during the save. Reload and review its current version.', 409, 'KNOWLEDGE_STALE')
  throw new KnowledgeError('Knowledge data could not be verified. Try again after the connection is restored.', 503, 'KNOWLEDGE_UNAVAILABLE')
}

export function createKnowledgeService(deps: Dependencies) {
  const database = deps.database, now = deps.now || (() => new Date()), ids = new Set<string>()
  const starters = (deps.starters || KNOWLEDGE_STARTERS).map(starter => {
    if (!/^builtin-[a-z0-9-]{1,120}$/.test(starter.id) || ids.has(starter.id)) throw new Error('Knowledge starter IDs must be unique builtin-prefixed slugs.')
    ids.add(starter.id)
    const { id, ...entry } = starter
    const content = knowledgeValuesSchema.parse(entry)
    return { id, ...content }
  })
  async function actor(admin = false) {
    try {
      const person = await requirePortalEmployee(admin, deps)
      await verifyPortalEmployee(database, person)
      return person
    } catch (error) { return failure(error) }
  }
  function sourceUrl(id: string, person: PortalEmployee) { return `${person.administrator ? '/admin' : '/staff'}/knowledge?articleId=${encodeURIComponent(id)}` }
  function builtinArticle(starter: (typeof starters)[number], person: PortalEmployee): KnowledgeArticle {
    return { ...starter, audience: [...starter.audience], origin: 'builtin', version: hash(starter), status: 'published', updatedAt: null, publishedAt: null, sourceUrl: sourceUrl(starter.id, person) }
  }
  function managedArticle(row: Row, person: PortalEmployee): KnowledgeArticle {
    const content = values(row.published_values), publishedAt = iso(row.published_at) || null
    return { id: String(row.id), ...content, origin: 'managed', version: hash({ content, publishedAt }), status: 'published', updatedAt: publishedAt, publishedAt, sourceUrl: sourceUrl(String(row.id), person) }
  }
  function document(row: Row): KnowledgeDocument {
    const draft = row.draft_values ? values(row.draft_values) : null, published = row.published_values ? values(row.published_values) : null
    if (!draft && !published) throw new KnowledgeError('This article has no saved content.', 503, 'KNOWLEDGE_STORAGE_INVALID')
    return { id: String(row.id), origin: 'managed', version: hash(row), status: row.status as KnowledgeDocument['status'], values: published || draft!, draft, updatedAt: iso(row.updated_at), publishedAt: row.published_at ? iso(row.published_at) : null }
  }
  const publicScope = `(a.status='published' AND a.published_values IS NOT NULL AND ($5 = true OR (a.published_values->'audience' @> jsonb_build_array($6::text))))`
  async function searchKnowledge(raw: unknown = {}): Promise<KnowledgeSearchResult> {
    const person = await actor(), parsed = knowledgeSearchSchema.safeParse(raw)
    if (!parsed.success) throw new KnowledgeError('Use a supported knowledge query, brand, category and page.')
    const input = parsed.data
    if (input.brand && !knownBrand(input.brand)) throw new KnowledgeError('Choose a supported brand.')
    const query = input.q.toLowerCase(), offset = (input.page - 1) * 20
    const matching = starters.filter(item => (person.administrator || item.audience.includes(person.role as (typeof item.audience)[number]))
      && (!input.brand || !item.brand || item.brand === input.brand) && (!input.category || item.category === input.category) && (!input.partType || item.partType === input.partType)
      && inKnowledgeCollection(item, input.collection)
      && (!query || `${item.title} ${item.summary} ${item.content}`.toLowerCase().includes(query)))
    const builtin = matching.slice(offset, offset + 21).map(item => builtinArticle(item, person)), room = 21 - builtin.length
    let managed: KnowledgeArticle[] = [], storageReady = true
    try {
      // Query even when the first page consists of built-ins so readiness is never guessed.
      const { rows } = await database.query(`SELECT a.id,a.published_values,a.published_at FROM public.knowledge_articles a
        WHERE ${publicScope}
          AND ($1::text IS NULL OR a.published_values->>'title' ILIKE $1 OR a.published_values->>'summary' ILIKE $1 OR a.published_values->>'content' ILIKE $1)
          AND ($2::text IS NULL OR a.published_values->>'brand' IS NULL OR a.published_values->>'brand'=$2)
          AND ($3::text IS NULL OR a.published_values->>'category'=$3) AND ($4::text IS NULL OR a.published_values->>'partType'=$4)
          AND ($9='all' OR ($9='faq' AND LOWER(a.published_values->>'title') LIKE 'faq:%') OR ($9='rebuttal' AND a.published_values->>'category'='sales_objections') OR ($9='history' AND a.published_values->>'category' IN ('part_history','customer_history')))
        ORDER BY a.published_at DESC,a.id LIMIT $7 OFFSET $8`,
      [input.q ? searchPattern(input.q) : null, input.brand || null, input.category || null, input.partType || null, person.administrator, person.role, Math.max(0, room), Math.max(0, offset - matching.length), input.collection])
      managed = rows.map(row => managedArticle(row, person))
    } catch (error) {
      if (['42P01', '42703'].includes(errorCode(error))) storageReady = false
      else return failure(error)
    }
    const articles = [...builtin, ...managed]
    return { articles: articles.slice(0, 20), page: input.page, pageSize: 20, hasMore: articles.length > 20, scope: person.administrator ? 'published_all' : 'published_for_role', checkedAt: now().toISOString(), storageReady }
  }
  async function getKnowledgeArticle(id: string): Promise<KnowledgeArticle | null> {
    const person = await actor()
    if (typeof id !== 'string' || (!/^builtin-[a-z0-9-]{1,120}$/.test(id) && !UUID.test(id))) throw new KnowledgeError('Choose a valid knowledge article.')
    const builtin = starters.find(item => item.id === id)
    if (builtin) return person.administrator || builtin.audience.includes(person.role as (typeof builtin.audience)[number]) ? builtinArticle(builtin, person) : null
    if (id.startsWith('builtin-')) return null
    try {
      const { rows } = await database.query(`SELECT a.id,a.published_values,a.published_at FROM public.knowledge_articles a
        WHERE a.id=$1 AND a.status='published' AND a.published_values IS NOT NULL AND ($2=true OR a.published_values->'audience' @> jsonb_build_array($3::text))`, [id, person.administrator, person.role])
      return rows[0] ? managedArticle(rows[0], person) : null
    } catch (error) { return failure(error) }
  }
  async function getKnowledgeDocument(id: string): Promise<KnowledgeDocument | null> {
    await actor(true)
    if (!UUID.test(id)) throw new KnowledgeError('Choose a managed article. Built-in guidance is read-only; copy it to a new draft to customize it.')
    try {
      const { rows } = await database.query('SELECT id,status,draft_values,published_values,revision,created_at,updated_at,published_at FROM public.knowledge_articles WHERE id=$1', [id])
      return rows[0] ? document(rows[0]) : null
    } catch (error) { return failure(error) }
  }
  async function listKnowledgeDocuments(raw: unknown = {}): Promise<KnowledgeAdminSearchResult> {
    await actor(true)
    const parsed = knowledgeSearchSchema.safeParse(raw)
    if (!parsed.success) throw new KnowledgeError('Use a supported knowledge query and page.')
    const input = parsed.data
    if (input.brand && !knownBrand(input.brand)) throw new KnowledgeError('Choose a supported brand.')
    try {
      const { rows } = await database.query(`SELECT id,status,draft_values,published_values,revision,created_at,updated_at,published_at FROM public.knowledge_articles
        WHERE ($1::text IS NULL OR COALESCE(draft_values,published_values)->>'title' ILIKE $1 OR COALESCE(draft_values,published_values)->>'summary' ILIKE $1)
          AND ($2::text IS NULL OR COALESCE(draft_values,published_values)->>'brand' IS NULL OR COALESCE(draft_values,published_values)->>'brand'=$2)
          AND ($3::text IS NULL OR COALESCE(draft_values,published_values)->>'category'=$3) AND ($4::text IS NULL OR COALESCE(draft_values,published_values)->>'partType'=$4)
          AND ($6='all' OR ($6='faq' AND LOWER(COALESCE(draft_values,published_values)->>'title') LIKE 'faq:%') OR ($6='rebuttal' AND COALESCE(draft_values,published_values)->>'category'='sales_objections') OR ($6='history' AND COALESCE(draft_values,published_values)->>'category' IN ('part_history','customer_history')))
        ORDER BY updated_at DESC,id LIMIT 21 OFFSET $5`, [input.q ? searchPattern(input.q) : null, input.brand || null, input.category || null, input.partType || null, (input.page - 1) * 20, input.collection])
      return { articles: rows.slice(0, 20).map(row => {
        const doc = document(row), content = doc.draft || doc.values
        return { id: doc.id, version: doc.version, status: doc.status, hasDraft: Boolean(doc.draft), title: content.title, summary: content.summary, category: content.category, partType: content.partType, brand: content.brand, sourceLabel: content.sourceLabel, updatedAt: doc.updatedAt, publishedAt: doc.publishedAt }
      }), page: input.page, hasMore: rows.length > 20, pageSize: 20, checkedAt: now().toISOString(), storageReady: true }
    } catch (error) {
      if (['42P01', '42703'].includes(errorCode(error))) return { articles: [], page: input.page, hasMore: false, pageSize: 20, checkedAt: now().toISOString(), storageReady: false }
      return failure(error)
    }
  }
  async function mutateKnowledge(raw: unknown): Promise<KnowledgeMutationResult> {
    const person = await actor(true), parsed = knowledgeMutationSchema.safeParse(raw)
    if (!parsed.success) throw new KnowledgeError(parsed.error.issues[0]?.message || 'Review the article content and saved version.')
    const input = parsed.data, payloadHash = hash(input)
    if (input.values?.brand && !knownBrand(input.values.brand)) throw new KnowledgeError('Choose a supported brand or make the guidance apply to all brands.')
    let client: PoolClient | undefined, committing = false, failed = true
    try {
      client = await database.connect(); await client.query('BEGIN')
      await client.query('SELECT pg_advisory_xact_lock(815232, 1)')
      if (person.source === 'owner') {
        if (!Number.isSafeInteger(person.sessionVersion) || (person.sessionVersion ?? -1) < 0) throw new PortalAccessError('Your administrator session version could not be verified. Sign in again.', 401, 'ACCESS_CHANGED')
        const current = (await client.query('SELECT session_version FROM public.admin_security_settings WHERE id=1 FOR SHARE')).rows[0]
        if (!current || Number(current.session_version) !== person.sessionVersion) throw new PortalAccessError('Owner credentials changed while this request was waiting. Sign in again.', 401, 'ACCESS_CHANGED')
      } else await verifyPortalEmployee(client, person, true)
      const previous = (await client.query('SELECT actor_id,payload_hash,response_json FROM public.knowledge_events WHERE id=$1', [input.requestId])).rows[0]
      if (previous) {
        if (previous.actor_id !== person.id || previous.payload_hash !== payloadHash) throw new KnowledgeError('This request ID belongs to a different knowledge action.', 409, 'REQUEST_CONFLICT')
        await client.query('COMMIT'); failed = false
        return { ...(json(previous.response_json) as KnowledgeMutationResult), requestId: input.requestId, intent: input.intent, duplicate: true }
      }
      const id = input.articleId || randomUUID()
      const current = (await client.query('SELECT id,status,draft_values,published_values,revision,created_at,updated_at,published_at FROM public.knowledge_articles WHERE id=$1 FOR UPDATE', [id])).rows[0]
      const before = current ? document(current) : null
      if (input.intent !== 'create_draft' && !before) throw new KnowledgeError('This article no longer exists.', 404, 'KNOWLEDGE_NOT_FOUND')
      if (before && before.version !== input.expectedVersion) throw new KnowledgeError('This article changed after you opened it. Reload and review the latest version.', 409, 'KNOWLEDGE_STALE')
      if (input.intent === 'create_draft') {
        await client.query("INSERT INTO public.knowledge_articles(id,status,draft_values,revision) VALUES($1,'draft',$2::jsonb,$3)", [id, JSON.stringify(input.values), randomUUID()])
      } else if (input.intent === 'save_draft') {
        await client.query('UPDATE public.knowledge_articles SET draft_values=$2::jsonb,revision=$3,updated_at=NOW() WHERE id=$1', [id, JSON.stringify(input.values), randomUUID()])
      } else if (input.intent === 'publish') {
        await client.query("UPDATE public.knowledge_articles SET published_values=$2::jsonb,draft_values=NULL,status='published',revision=$3,published_at=NOW(),updated_at=NOW() WHERE id=$1", [id, JSON.stringify(input.values), randomUUID()])
      } else {
        if (before?.status !== 'published') throw new KnowledgeError('This article is already private.', 409, 'KNOWLEDGE_ALREADY_PRIVATE')
        await client.query("UPDATE public.knowledge_articles SET status='unpublished',revision=$2,updated_at=NOW() WHERE id=$1", [id, randomUUID()])
      }
      const next = document((await client.query('SELECT id,status,draft_values,published_values,revision,created_at,updated_at,published_at FROM public.knowledge_articles WHERE id=$1', [id])).rows[0])
      const message = input.intent === 'publish' ? 'Published for the selected departments.' : input.intent === 'unpublish' ? 'Unpublished. Staff search and AI retrieval can no longer read this article.' : 'Private draft saved. Published guidance is unchanged.'
      const result = { document: next, message, requestId: input.requestId, intent: input.intent }
      await client.query(`INSERT INTO public.knowledge_events(id,article_id,actor_id,actor_email,actor_name,actor_role,intent,payload_hash,previous_version,next_version,response_json)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb)`, [input.requestId, id, person.id, person.email, person.name, person.role, input.intent, payloadHash, before?.version || null, next.version, JSON.stringify(result)])
      committing = true; await client.query('COMMIT'); failed = false
      return result
    } catch (error) {
      if (client) await client.query('ROLLBACK').catch(() => undefined)
      if (committing && !['40001', '40P01'].includes(errorCode(error))) throw new KnowledgeError('The save acknowledgment was lost. Reload the article or retry the exact saved request.', 503, 'KNOWLEDGE_SAVE_UNCERTAIN')
      return failure(error)
    } finally { client?.release(failed) }
  }
  async function getKnowledgeHistory(raw: unknown = {}): Promise<KnowledgeHistoryResult> {
    await actor(true)
    const parsed = knowledgeHistorySchema.safeParse(raw)
    if (!parsed.success) throw new KnowledgeError('Choose a valid article and history page.')
    const { articleId, page } = parsed.data
    try {
      if (articleId && !(await database.query('SELECT id FROM public.knowledge_articles WHERE id=$1', [articleId])).rows.length) throw new KnowledgeError('Managed article not found.', 404, 'KNOWLEDGE_NOT_FOUND')
      const { rows } = await database.query(`SELECT id,article_id,actor_id,actor_email,actor_name,actor_role,intent,previous_version,next_version,response_json,created_at FROM public.knowledge_events
        WHERE ($1::uuid IS NULL OR article_id=$1) ORDER BY created_at DESC,id DESC LIMIT 21 OFFSET $2`, [articleId || null, (page - 1) * 20])
      const events: KnowledgeRevision[] = rows.slice(0, 20).map(row => {
        const stored = json(row.response_json) as KnowledgeMutationResult | null, doc = stored?.document
        if (!doc || doc.id !== String(row.article_id) || doc.version !== row.next_version || !/^[a-f0-9]{64}$/.test(doc.version)
          || doc.origin !== 'managed' || !['draft', 'published', 'unpublished'].includes(doc.status)
          || !['create_draft', 'save_draft', 'publish', 'unpublish'].includes(String(row.intent))
          || !knowledgeValuesSchema.safeParse(doc.values).success || (doc.draft !== null && !knowledgeValuesSchema.safeParse(doc.draft).success)) {
          throw new KnowledgeError('A saved history snapshot needs an administrator storage review.', 503, 'KNOWLEDGE_HISTORY_INVALID')
        }
        return { id: String(row.id), articleId: String(row.article_id), actor: { id: String(row.actor_id), name: String(row.actor_name), email: String(row.actor_email), role: String(row.actor_role) }, intent: row.intent as KnowledgeRevision['intent'], previousVersion: row.previous_version ? String(row.previous_version) : null, nextVersion: String(row.next_version), createdAt: iso(row.created_at), document: doc }
      })
      return { events, articleId: articleId || null, page, pageSize: 20, hasMore: rows.length > 20, checkedAt: now().toISOString() }
    } catch (error) { return failure(error) }
  }
  return { searchKnowledge, getKnowledgeArticle, getKnowledgeDocument, listKnowledgeDocuments, mutateKnowledge, getKnowledgeHistory }
}

export const { searchKnowledge, getKnowledgeArticle, getKnowledgeDocument, listKnowledgeDocuments, mutateKnowledge, getKnowledgeHistory } = createKnowledgeService({ database: pool, admin: getAdminSession, staff: getStaffSession })
