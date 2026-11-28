# Embedded AI model selection

The existing admin and staff assistant panels offer four choices without leaving the dashboard:

| Choice | Server resolution |
| --- | --- |
| Configured default | Valid `AUAPW_ADMIN_AI_MODEL`, otherwise `openai/gpt-4o-mini` |
| OpenAI · GPT-4o mini | `openai/gpt-4o-mini` |
| Anthropic · Claude Sonnet 4.5 | `anthropic/claude-sonnet-4.5` |
| Anthropic · Claude Haiku 4.5 | `anthropic/claude-haiku-4.5` |

The selection belongs to the current panel. It applies to the next request, including an automatic continuation after an explicit catalog-tool approval. The selector is disabled while a request is submitted or streaming. The transport resolves the current choice from a stable reference for every request, so it does not keep the initial model after the user changes the dropdown. Reopening a fresh panel starts with Configured default.

Models use the deployment's existing server-side AI Gateway/API connection. A ChatGPT subscription does not configure that API connection or supply credentials to the application. The selector contains no API keys, account tokens, configurable provider URL or arbitrary model input. A provider that is not available to the configured server account returns a sanitized unavailable response.

## Permission and approval boundaries

Both endpoints authenticate before reading the request body or constructing an agent. The browser may send only `default` or one of the three exact preset IDs. The server rejects arbitrary models and extra fields that try to supply an actor, role, provider, API key, tool list or approval policy. The trusted deployment environment can still configure another default gateway model, preserving the existing behavior.

Every admin model uses the same tools and the same explicit catalog approval requirements. Stored user/role/access commands keep their separate persisted approval route. Every staff model uses the same server-derived staff identity, department, active tools and assigned-record queries. Selecting a model cannot enable administrator tools, access another person's records or authorize sending messages.

Admin chat history preserves exact SDK tool inputs, approval IDs and decisions so valid approval continuations keep working. User-supplied system messages and tool parts are rejected, and file attachments are unsupported. The installed SDK validates complete tool-part schemas against the agent's tools before inference. Staff history continues through its stricter text-only normalizer, excluding browser-supplied approvals, tool results, files and metadata.

Browser requests require same-origin JSON. Admin request bodies are bounded to 256 KiB, staff bodies to 64 KiB, and both envelopes allow at most 40 messages. Server streaming uses the request abort signal, a 45-second timeout and private/no-store response headers. Provider and authorization failures do not expose raw errors. An admin stream failure does not claim that an earlier approved mutation was rolled back; the user is directed to check the saved action status.

## Record context

`AssistantPanel` also accepts an optional `contextPrompt` prop. Its **Ask about this record** button places a bounded suggestion into the editable input. Rendering the panel or choosing the context button never sends a request automatically. Knowledge and product pages can use exact source IDs in this prompt, then require the assistant to read the current permitted source before answering.

## Implementation and verification

- `lib/ai/model-presets.ts` contains client-safe choices and an exact membership check.
- `lib/ai/model-config.ts` resolves server choices and the trusted environment default.
- `lib/ai/assistant-transport.ts` supplies a current-model body resolver to the installed AI SDK transport.
- `lib/ai/assistant-request.ts` enforces the shared envelope, size/origin rules and admin history boundaries.
- `createAdminAssistant(modelChoice?)` preserves the existing `adminAssistant` export.
- `createStaffAssistant(staff, dependencies?, modelChoice?)` retains its existing test dependency injection and role scope.

`scripts/assistant-models.test.cjs` covers each preset/default, invalid models and override attempts, authorization/origin/body limits, unchanged role/approval rules, exact approval history, the installed SDK's transport and schema validation, dynamic dropdown selection and editable record prompts. It uses mocked inference and does not call a paid model or change provider configuration.
