import { createAgentUIStreamResponse } from 'ai'
import { getStaffSession } from '@/lib/staff-auth'
import { createStaffAssistant, normalizeStaffMessages, StaffAssistantError } from '@/lib/staff-assistant'
import { AssistantModelSelectionError } from '@/lib/ai/model-config'
import { AssistantRequestError, assistantResponseHeaders as headers, readAssistantRequest } from '@/lib/ai/assistant-request'

export const runtime = 'nodejs'
export const maxDuration = 60

export async function POST(request: Request) {
  try {
    const staff = await getStaffSession()
    if (!staff) return Response.json({ error: 'Staff sign-in is required.' }, { status: 401, headers })
    const body = await readAssistantRequest(request, 64 * 1024)
    const uiMessages = normalizeStaffMessages(body.messages)
    return await createAgentUIStreamResponse({
      agent: createStaffAssistant(staff, undefined, body.model), uiMessages, headers, abortSignal: request.signal, timeout: 45_000,
      onError: () => 'The staff assistant is unavailable. No business action was executed. Please try again.',
    })
  } catch (error) {
    if (error instanceof StaffAssistantError || error instanceof AssistantRequestError || error instanceof AssistantModelSelectionError) return Response.json({ error: error.message }, { status: error instanceof AssistantModelSelectionError ? 400 : error.status, headers })
    return Response.json({ error: 'The staff assistant is unavailable. No business action was executed.' }, { status: 503, headers })
  }
}
