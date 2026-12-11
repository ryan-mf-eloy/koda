# Verification log

One entry per verification marker checked (L28 §1, §5.9 item 7): marker, document and line,
evidence, result. Newest milestone first.

## M2

### `m2-verify` item 1: models.dev `api.json` shape

- **Document:** L04 §5.3, line 466 ("models.dev shape").
- **Checked:** 2026-12-11, `GET https://models.dev/api.json` (the download `pnpm catalogue:update`
  makes; the committed `resources/catalogue.json.gz` is its output for the mapped providers).
- **Evidence:** the body is a map of provider id → `{ id, name, models }`; `models` maps model id →
  `{ id, name, description?, family?, type?, reasoning, reasoning_options?, tool_call,
structured_output?, knowledge?, release_date, modalities: { input, output }, open_weights,
limit: { context, output, input? }, status?, cost? }`. `cost` holds `input`, `output`,
  `cache_read`, `cache_write`, `input_audio`, `output_audio`, `reasoning`, `tiers` (each with
  `tier: { type: 'context', size }`) and `context_over_200k`, in USD per 1M tokens.
  `reasoning_options` entries are `{ type: 'toggle' }`, `{ type: 'effort', values }` or
  `{ type: 'budget_tokens', min, max }`. `status` is `deprecated`, `beta` or `alpha`. `type`
  includes `chat`, `embedding`, `image`, `video`, `realtime`, `reranking`, `transcription`,
  `speech`. There is no `ollama` provider (only `ollama-cloud`), so Ollama models use local-server
  data only, as §5.3's brand map allows.
- **Result:** confirmed, with the additions above. Package A's schema
  (`src/core/catalogue/models-dev.ts`) follows it; `snapshot.test.ts` parses the committed file.

### `m2-verify` item 3: `providerOptions` keys per family under AI SDK 7 (unit half)

- **Document:** L04 §5.6, line 541.
- **Checked:** 2026-12-11, against the type declarations and option schemas of the pinned packages
  (`node_modules/<package>/dist/index.d.ts` and the provider-options schema in each package's
  source map): `@ai-sdk/anthropic` 4.0.119, `@ai-sdk/openai` 4.0.133, `@ai-sdk/google` 4.0.138,
  `@ai-sdk/xai` 5.0.61, `@ai-sdk/deepseek` 3.0.97, `@ai-sdk/mistral` 4.0.98,
  `@ai-sdk/openai-compatible` 3.0.104, `@openrouter/ai-sdk-provider` 3.1.0.
- **Evidence:** Anthropic `{ anthropic: { effort: 'low'|'medium'|'high'|'xhigh'|'max', thinking:
{ type: 'adaptive' | 'enabled', budgetTokens } | { type: 'disabled' } } }`; OpenAI
  `{ openai: { reasoningEffort } }` (`none`…`max`); Google `{ google: { thinkingConfig: {
thinkingLevel } } }` (Gemini 3) or `thinkingBudget` (2.5); xAI `{ xai: { reasoningEffort } }`;
  DeepSeek `{ deepseek: { thinking: { type }, reasoningEffort } }` (`low`, `high`, `max`); Mistral
  `{ mistral: { reasoningEffort } }`; OpenRouter `{ openrouter: { reasoning: { effort } |
{ enabled } } }`; OpenAI-compatible `{ openaiCompatible: { reasoningEffort } }`, and unknown keys
  under the provider's own name pass into the body (how Ollama's `think` would travel; whether the
  endpoint honours it is item 7, package D).
- **Result:** confirmed for the unit half: `src/core/catalogue/families.ts` builds these payloads
  and `effort.test.ts` (L04 AC 9) asserts each family and level. Still open: the integration half
  (the fake provider sees the same body), package D.

### Bundled plan list (`resources/plans.json`, L04 §2.8)

- **Checked:** 2026-12-11, claude.com/pricing: Claude Pro $20/month, Claude Max $100/month, Claude
  Ultra $200/month (monthly billing, US list price).
- **Result:** those three are in the file with `effectiveFrom` 2026-12-11. ChatGPT, Copilot and
  SuperGrok list prices could not be checked from this environment, so they are left out (L04 §2.8
  as edited: no guessed price).
