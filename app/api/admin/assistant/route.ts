import { createAgentUIStreamResponse } from "ai"
import { getAdminSession } from "@/lib/admin-auth"
import { createAdminAssistant } from "@/lib/admin-assistant"
import { AssistantModelSelectionError } from '@/lib/ai/model-config'
import { AssistantRequestError, assistantResponseHeaders, readAssistantRequest, validateAdminConversation } from '@/lib/ai/assistant-request'

export const runtime = 'nodejs'
export const maxDuration = 60

export async function POST(request: Request) {
  try {
    if (!(await getAdminSession())) return Response.json({ error: 'Administrator sign-in is required.' }, { status: 401, headers: assistantResponseHeaders })
    const body = await readAssistantRequest(request)
    return await createAgentUIStreamResponse({
      agent: createAdminAssistant(body.model), uiMessages: validateAdminConversation(body.messages),
      headers: assistantResponseHeaders, abortSignal: request.signal, timeout: 45_000,
      onError: () => 'The assistant request could not be completed. Check any saved action status before retrying.',
    })
  } catch (error) {
    if (error instanceof AssistantRequestError || error instanceof AssistantModelSelectionError) return Response.json({ error: error.message }, { status: error instanceof AssistantRequestError ? error.status : 400, headers: assistantResponseHeaders })
    return Response.json({ error: 'The assistant is unavailable. Check any saved action status before retrying.' }, { status: 503, headers: assistantResponseHeaders })
  }
}
