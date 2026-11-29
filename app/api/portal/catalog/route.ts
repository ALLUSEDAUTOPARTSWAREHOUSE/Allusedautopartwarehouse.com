import { portalCatalogIndex, portalCatalogProduct } from '@/lib/portal-catalog'
import { knowledgeFailure, knowledgeHeaders } from '@/lib/knowledge-http'

export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams, brand = params.get('brand'), slug = params.get('slug')
    if (slug) {
      const product = await portalCatalogProduct(brand || '', slug)
      return Response.json(product ? { product } : { error: 'Published product not found.' }, { status: product ? 200 : 404, headers: knowledgeHeaders })
    }
    return Response.json(await portalCatalogIndex({ q: params.get('q') || '', page: params.has('page') ? Number(params.get('page')) : 1, ...(brand ? { brand } : {}) }), { headers: knowledgeHeaders })
  } catch (error) { return knowledgeFailure(error) }
}
