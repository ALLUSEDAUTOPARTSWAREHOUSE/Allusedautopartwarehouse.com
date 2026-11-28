/** Client-safe choices only. Deployment secrets and configured model IDs stay server-side. */
export const ADMIN_AI_MODEL_PRESETS = [
  { provider: 'OpenAI', label: 'GPT-6.2 Sol', model: 'openai/gpt-6.2-sol' },
  { provider: 'OpenAI', label: 'GPT-6.2 Astra', model: 'openai/gpt-6.2-astra' },
  { provider: 'Anthropic', label: 'Claude Sonnet 5.5', model: 'anthropic/claude-sonnet-5.5' },
  { provider: 'Anthropic', label: 'Claude Haiku 5.5', model: 'anthropic/claude-haiku-5.5' },
  { provider: 'OpenAI', label: 'GPT-4o mini', model: 'openai/gpt-4o-mini' },
  { provider: 'Anthropic', label: 'Claude Sonnet 4.5', model: 'anthropic/claude-sonnet-4.5' },
  { provider: 'Anthropic', label: 'Claude Haiku 4.5', model: 'anthropic/claude-haiku-4.5' },
] as const

export type AssistantModelChoice = 'default' | typeof ADMIN_AI_MODEL_PRESETS[number]['model']
export function isAssistantModelChoice(value: unknown): value is AssistantModelChoice {
  return value === 'default' || ADMIN_AI_MODEL_PRESETS.some(preset => preset.model === value)
}

/** A per-panel imperative selection handle. React renders from its separate
 * model-choice state; the transport reads this handle only when sending. */
export function createAssistantModelSelection() {
  let current: AssistantModelChoice = 'default'
  return {
    getModel: () => current,
    select(value: unknown) {
      if (!isAssistantModelChoice(value)) return false
      current = value
      return true
    },
  }
}
