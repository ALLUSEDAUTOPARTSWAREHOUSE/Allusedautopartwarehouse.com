import { isSameOriginRequest } from '@/lib/request-origin'
import { KnowledgeError } from '@/lib/knowledge'
import { PortalAccessError } from '@/lib/portal-employee'
import { PortalCatalogError } from '@/lib/portal-catalog'

export const knowledgeHeaders = { 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' }
export function knowledgeFailure(error: unknown) {
  const known = error instanceof KnowledgeError || error instanceof PortalAccessError || error instanceof PortalCatalogError
  return Response.json({ error: known ? error.message : 'Portal data is temporarily unavailable.', code: known ? error.code : 'PORTAL_UNAVAILABLE' }, { status: known ? error.status : 503, headers: knowledgeHeaders })
}
export async function readKnowledgeBody(request: Request): Promise<unknown> {
  if (!isSameOriginRequest(request)) throw new KnowledgeError('Invalid origin.', 403)
  if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/json')) throw new KnowledgeError('Send a JSON request.', 415)
  const reader = request.body?.getReader(), decoder = new TextDecoder()
  let raw = '', bytes = 0
  if (reader) for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    bytes += value.byteLength
    if (bytes > 98304) { await reader.cancel(); throw new KnowledgeError('The knowledge request is too large.', 413) }
    raw += decoder.decode(value, { stream: true })
  }
  raw += decoder.decode()
  try { return JSON.parse(raw) } catch { throw new KnowledgeError('Invalid JSON.', 400) }
}
export function knowledgeQuery(params: URLSearchParams) {
  return { q: params.get('q') || '', page: params.has('page') ? Number(params.get('page')) : 1,
    ...(params.get('collection') ? { collection: params.get('collection') } : {}),
    ...(params.get('brand') ? { brand: params.get('brand') } : {}), ...(params.get('category') ? { category: params.get('category') } : {}), ...(params.get('partType') ? { partType: params.get('partType') } : {}),
  }
}
