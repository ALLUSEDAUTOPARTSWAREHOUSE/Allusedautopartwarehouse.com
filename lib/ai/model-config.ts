import "server-only"
import { isAssistantModelChoice } from '@/lib/ai/model-presets'
export { ADMIN_AI_MODEL_PRESETS } from '@/lib/ai/model-presets'

/**
 * Admin AI uses the AI SDK's existing model routing through AI Gateway.
 * Select an OpenAI or Anthropic model with AUAPW_ADMIN_AI_MODEL without
 * changing application code. The default remains OpenAI GPT-4o mini.
 */
export const DEFAULT_ADMIN_AI_MODEL = "openai/gpt-4o-mini"

const MODEL_ID_PATTERN = /^[a-z0-9][a-z0-9._/-]{0,100}$/i

export class AssistantModelSelectionError extends Error {
  constructor() { super('Choose a supported assistant model.'); this.name = 'AssistantModelSelectionError' }
}

/** Browser choices are an exact allowlist. Only the trusted environment can
 * configure another gateway model, through the explicit default selection. */
export function getAdminAssistantModel(selection: unknown = 'default'): string {
  if (!isAssistantModelChoice(selection)) throw new AssistantModelSelectionError()
  if (selection !== 'default') return selection
  const configured = process.env.AUAPW_ADMIN_AI_MODEL?.trim()
  if (configured && MODEL_ID_PATTERN.test(configured)) return configured
  return DEFAULT_ADMIN_AI_MODEL
}
