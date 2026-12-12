# Embedded AI model selection

The admin and department assistant panels offer the following choices without leaving the dashboard. The optional current models were checked against the live AI Gateway catalog on 28 November 2026; all listed models advertise tool use. Account access and a successful runtime request remain separate checks.

| Choice | Server resolution |
| --- | --- |
| Configured default | Valid `AUAPW_ADMIN_AI_MODEL`, otherwise `openai/gpt-4o-mini` |
| OpenAI · GPT-6.2 Sol | `openai/gpt-6.2-sol` |
| OpenAI · GPT-6.2 Astra | `openai/gpt-6.2-astra` |
| Anthropic · Claude Fable 5.2 | `anthropic/claude-fable-5.2` |
| Anthropic · Claude Sonnet 5.5 | `anthropic/claude-sonnet-5.5` |
| Anthropic · Claude Haiku 5.5 | `anthropic/claude-haiku-5.5` |
| OpenAI · GPT-4o mini | `openai/gpt-4o-mini` |
| Anthropic · Claude Sonnet 4.5 | `anthropic/claude-sonnet-4.5` |
| Anthropic · Claude Haiku 4.5 | `anthropic/claude-haiku-4.5` |

The selection belongs to the current panel. It applies to the next request, including an automatic continuation after an explicit catalog-tool approval. The selector is disabled while a request is submitted or streaming. The transport resolves the current choice from a stable reference for every request, so it does not keep the initial model after the user changes the dropdown. Reopening a fresh panel starts with Configured default.

Models use the deployment's existing server-side AI Gateway connection. The installed SDK uses `AI_GATEWAY_API_KEY` when supplied; otherwise it obtains the Vercel OIDC token. An explicitly supplied invalid key takes precedence over OIDC and must be corrected in the protected deployment configuration. Other hosting environments require the API-key configuration. A selectable model or configured credential does not establish provider authorization, available credits or a successful response.

ChatGPT and claude.com subscriptions do not supply API credentials to this application. The dashboard calls OpenAI/Anthropic models through the server integration; it does not embed the consumer websites or copy their account sessions. Existing model choices and the low-cost deployment default remain unchanged until an operator selects another preset or explicitly changes the server default. Model selection can affect provider charges.

Claude Fable 5.2 (AUAPW Expert) is Anthropic's most capable model and costs more than the other presets ($8 input / $40 output per million tokens). It always thinks before it answers, so its requests use low effort to stay inside each request's output limit and timeout. Its Gateway routing is pinned to Anthropic, and a safety-classifier refusal is retried on a model Anthropic recommends. Anthropic requires 30-day data retention for this model: an AI Gateway team that enforces zero data retention gets an error for every Fable request.

The selector contains no API keys, account tokens, configurable provider URL or arbitrary model input. A provider that is not available to the configured server account returns a sanitized unavailable response.

## Permission and approval boundaries

Both endpoints authenticate before reading the request body or constructing an agent. The browser may send only `default` or one of the exact preset IDs. The server rejects arbitrary models and extra fields that try to supply an actor, role, provider, API key, tool list or approval policy. The trusted deployment environment can still configure another default gateway model, preserving the existing behavior.

Every admin model uses the same base tools and the same explicit catalog approval requirements. Stored user/role/access commands keep their separate persisted approval route. A clear current administrator request such as `Create user teammate@example.test` binds a narrowly scoped email-only capability to that exact recipient and department. It creates only Limited access and sends the setup invitation with the saved request identity; it does not require another approval for that explicit request. An email mentioned in a customer record, quoted text or previous message never grants this capability. All-access grants remain on the separate reviewed path.

Every staff model uses the same server-derived staff identity, department, active tools and assigned-record queries. Selecting a model cannot enable administrator tools, access another person's records or authorize sending messages. The dedicated administrator email-only form uses the same protected provisioning service without requiring a model response.

Admin chat history preserves exact SDK tool inputs, approval IDs and decisions so valid approval continuations keep working. User-supplied system messages and tool parts are rejected, and file attachments are unsupported. The installed SDK validates complete tool-part schemas against the agent's tools before inference. Staff history continues through its stricter text-only normalizer, excluding browser-supplied approvals, tool results, files and metadata.

Browser requests require same-origin JSON. Admin request bodies are bounded to 256 KiB, staff bodies to 64 KiB, and both envelopes allow at most 40 messages. Server streaming uses the request abort signal, a 45-second timeout and private/no-store response headers. Provider and authorization failures do not expose raw errors. An admin stream failure does not claim that an earlier approved mutation was rolled back; the user is directed to check the saved action status.

## Record context

`AssistantPanel` also accepts an optional `contextPrompt` prop. Its **Ask about this record** button places a bounded suggestion into the editable input. Rendering the panel or choosing the context button never sends a request automatically. Knowledge and product pages can use exact source IDs in this prompt, then require the assistant to read the current permitted source before answering.

## Implementation and verification

- `lib/ai/model-presets.ts` contains client-safe choices and an exact membership check.
- `lib/ai/model-config.ts` resolves server choices and the trusted environment default.
- `lib/ai/assistant-transport.ts` supplies a current-model body resolver to the installed AI SDK transport.
- `lib/ai/assistant-request.ts` enforces the shared envelope, size/origin rules and admin history boundaries.
- `createAdminAssistant(modelChoice?, options?)` preserves the existing `adminAssistant` export. The optional provisioning intent is derived by the authenticated server route from the current explicit command, never accepted as a browser-supplied actor or permission.
- `createStaffAssistant(staff, dependencies?, modelChoice?)` retains its existing test dependency injection and role scope.

`scripts/assistant-models.test.cjs` covers each preset/default, invalid models and override attempts, authorization/origin/body limits, unchanged role/approval rules, exact approval history, the installed SDK's transport and schema validation, dynamic dropdown selection and editable record prompts. It uses mocked inference and does not call a paid model or change provider configuration.
