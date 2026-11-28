import { getKnowledgeArticle, searchKnowledge } from '@/lib/knowledge'
import { knowledgeFailure, knowledgeHeaders, knowledgeQuery } from '@/lib/knowledge-http'

export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams, id = params.get('id')
    if (id) {
      const article = await getKnowledgeArticle(id)
      return Response.json(article ? { article } : { error: 'Article not found.' }, { status: article ? 200 : 404, headers: knowledgeHeaders })
    }
    return Response.json(await searchKnowledge(knowledgeQuery(params)), { headers: knowledgeHeaders })
  } catch (error) { return knowledgeFailure(error) }
}
