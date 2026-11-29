import 'server-only'
import { isSameOriginRequest } from '@/lib/request-origin'
import type { UIMessage } from 'ai'
import { z } from 'zod'
import { isAssistantModelChoice, type AssistantModelChoice } from '@/lib/ai/model-presets'

export const assistantResponseHeaders = { 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' }
export class AssistantRequestError extends Error {
  constructor(message: string, readonly status = 400) { super(message); this.name = 'AssistantRequestError' }
}
const requestSchema = z.object({
  messages: z.array(z.unknown()).min(1).max(40),
  model: z.custom<AssistantModelChoice>(isAssistantModelChoice, 'Choose a supported assistant model.').optional().default('default'),
  id: z.string().min(1).max(200).optional(),
  trigger: z.enum(['submit-message', 'regenerate-message']).optional(),
  messageId: z.string().min(1).max(200).optional(),
}).strict()

/** Shared transport envelope. Authentication must happen before calling this. */
export async function readAssistantRequest(request: Request, maxBytes = 256 * 1024) {
  if (!isSameOriginRequest(request)) throw new AssistantRequestError('Invalid origin.', 403)
  if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') throw new AssistantRequestError('Send a JSON conversation.', 415)
  if (Number(request.headers.get('content-length')) > maxBytes) throw new AssistantRequestError('Conversation is too large. Start a new conversation.', 413)
  const reader = request.body?.getReader(), decoder = new TextDecoder()
  let raw = '', bytes = 0
  if (reader) {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      bytes += value.byteLength
      if (bytes > maxBytes) { await reader.cancel(); throw new AssistantRequestError('Conversation is too large. Start a new conversation.', 413) }
      raw += decoder.decode(value, { stream: true })
    }
    raw += decoder.decode()
  }
  let body: unknown
  try { body = JSON.parse(raw) } catch { throw new AssistantRequestError('Invalid JSON conversation.') }
  const parsed = requestSchema.safeParse(body)
  if (!parsed.success) throw new AssistantRequestError('Send a supported model and between 1 and 40 conversation messages. Only documented chat fields are accepted.')
  return parsed.data
}

/** Preserve authenticated admin tool/approval history for the SDK's validation
 * and resume flow. System messages and user-supplied tool parts are rejected. */
export function validateAdminConversation(input: unknown[]): UIMessage[] {
  for (const value of input) {
    if (!value || typeof value !== 'object' || !('id' in value) || typeof value.id !== 'string' || !value.id || value.id.length > 200 || !('role' in value) || (value.role !== 'user' && value.role !== 'assistant') || !('parts' in value) || !Array.isArray(value.parts) || !value.parts.length || value.parts.length > 150) throw new AssistantRequestError('Invalid conversation messages.')
    for (const part of value.parts) {
      if (!part || typeof part !== 'object' || !('type' in part) || typeof part.type !== 'string') throw new AssistantRequestError('Invalid conversation parts.')
      if (value.role === 'user' && part.type !== 'text') throw new AssistantRequestError('Send a text question to the assistant.')
      if (part.type === 'file') throw new AssistantRequestError('File attachments are not supported by this dashboard assistant.')
      if (part.type === 'text' && (!('text' in part) || typeof part.text !== 'string' || part.text.length > 24000)) throw new AssistantRequestError('A conversation message is too long.')
    }
  }
  // createAgentUIStreamResponse validates the complete SDK part schemas. Do not
  // strip approval IDs, decisions or tool inputs from a valid admin resume.
  return input as UIMessage[]
}
