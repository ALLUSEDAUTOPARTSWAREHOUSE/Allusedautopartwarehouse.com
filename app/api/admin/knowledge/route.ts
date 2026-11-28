import { revalidatePath } from 'next/cache'
import { getAdminSession } from '@/lib/admin-auth'
import { getKnowledgeDocument, getKnowledgeHistory, listKnowledgeDocuments, mutateKnowledge } from '@/lib/knowledge'
import { knowledgeFailure, knowledgeHeaders, knowledgeQuery, readKnowledgeBody } from '@/lib/knowledge-http'

export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams, id = params.get('id')
    if (params.get('view') === 'history') return Response.json(await getKnowledgeHistory({ ...(id ? { articleId: id } : {}), page: params.has('page') ? Number(params.get('page')) : 1 }), { headers: knowledgeHeaders })
    if (id) {
      const document = await getKnowledgeDocument(id)
      return Response.json(document ? { document } : { error: 'Managed article not found.' }, { status: document ? 200 : 404, headers: knowledgeHeaders })
    }
    return Response.json(await listKnowledgeDocuments(knowledgeQuery(params)), { headers: knowledgeHeaders })
  } catch (error) { return knowledgeFailure(error) }
}
export async function POST(request: Request) {
  try {
    if (!await getAdminSession()) return Response.json({ error: 'Unauthorized' }, { status: 401, headers: knowledgeHeaders })
    const result = await mutateKnowledge(await readKnowledgeBody(request))
    revalidatePath('/admin/knowledge'); revalidatePath('/staff/knowledge')
    return Response.json(result, { headers: knowledgeHeaders })
  } catch (error) { return knowledgeFailure(error) }
}
