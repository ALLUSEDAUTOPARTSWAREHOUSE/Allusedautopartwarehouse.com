import { DefaultChatTransport, type UIMessage } from 'ai'
import type { AssistantModelChoice } from '@/lib/ai/model-presets'

/** Resolve selection for every request, including automatic approval resumes.
 * The stable getter works even if useChat retains its initial transport. */
export function createAssistantTransport<Message extends UIMessage>(api: string, getModel: () => AssistantModelChoice, fetcher?: typeof fetch) {
  return new DefaultChatTransport<Message>({ api, body: () => ({ model: getModel() }), ...(fetcher ? { fetch: fetcher } : {}) })
}
