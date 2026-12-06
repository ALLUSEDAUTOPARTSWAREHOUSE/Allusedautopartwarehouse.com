import { isSameOriginRequest } from '@/lib/request-origin'
import { ProductEditorError } from '@/lib/product-editor'

export const productEditorHeaders = { 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' }
export function productEditorFailure(error: unknown) {
  return Response.json({ error: error instanceof ProductEditorError ? error.message : 'Product editor data is temporarily unavailable.', code: error instanceof ProductEditorError ? error.code : 'PRODUCT_UNAVAILABLE' }, { status: error instanceof ProductEditorError ? error.status : 503, headers: productEditorHeaders })
}
export async function readProductEditorBody(request: Request): Promise<unknown> {
  if (!isSameOriginRequest(request)) throw new ProductEditorError('Invalid origin.', 403)
  if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/json')) throw new ProductEditorError('Send a JSON request.', 415)
  const reader = request.body?.getReader(), decoder = new TextDecoder()
  let raw = '', bytes = 0
  if (reader) for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    bytes += value.byteLength
    if (bytes > 32768) { await reader.cancel(); throw new ProductEditorError('The product request is too large.', 413) }
    raw += decoder.decode(value, { stream: true })
  }
  raw += decoder.decode()
  try { return JSON.parse(raw) } catch { throw new ProductEditorError('Invalid JSON.', 400) }
}
