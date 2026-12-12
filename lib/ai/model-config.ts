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

/**
 * Claude Fable 5.2 always thinks, and its thinking counts toward each call's
 * small output cap and 25-45 second timeout. Low effort keeps a reply inside
 * both. The admin assistant replays its history, but its system prompt has
 * today's date and its tools change with provisioning intent. Fable 5.2 rejects
 * replayed thinking after such a change, so `drop_block` drops that thinking.
 * `fallbacks` retries a safety-classifier refusal on a model Anthropic
 * recommends. Only Anthropic's own API supports it, so Gateway routing is
 * pinned to Anthropic for this model.
 */
const ALWAYS_THINKING_CLAUDE_MODELS = new Set(['anthropic/claude-fable-5.2'])

export function getAdminAssistantProviderOptions(model: string) {
  if (!ALWAYS_THINKING_CLAUDE_MODELS.has(model)) return undefined
  return {
    anthropic: { effort: 'low', thinking: { type: 'adaptive', blockBinding: { prefixMismatchBehavior: 'drop_block' } }, fallbacks: 'default' },
    gateway: { only: ['anthropic'] },
  }
}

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
