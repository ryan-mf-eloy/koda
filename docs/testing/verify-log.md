# Verification log

One entry per verification marker checked (L28 §1, §5.9 item 7): the marker, the document and line
it sits on, the evidence, and the result. Newest milestone first; within a milestone, items in the
order of their list. "Verified (package)" means checked against the pinned package source and
exercised by a test through provider-net's funnel against the fake provider server; it says what
Koda sends and parses, not what a vendor answers today. Items that need a live vendor stay open
until the opt-in smoke run (L28 §5.8, `pnpm test:smoke`).

## M3

Items of `docs/plan/m3-work-breakdown.md` §5.4.

### `m3-verify` item 4: provider-native web search (package U)

- **Document:** breakdown §5.4 item 4 and Q9; L08 §5.10 (`web_search` row), R109.
- **Checked:** 2026-12-12, against the installed provider packages (type declarations in
  `node_modules/@ai-sdk/*/dist/index.d.ts`).
- **Evidence:** provider-executed search tools exist in `@ai-sdk/anthropic` 4.0.119
  (`tools.webSearch_20250305`, `webSearch_20260209`, `webSearch_20260318`), `@ai-sdk/openai`
  4.0.133 (`tools.webSearch`, `webSearchPreview`), `@ai-sdk/google` 4.0.138 (`tools.googleSearch`),
  `@ai-sdk/xai` 5.0.61 (`tools.webSearch`), `@ai-sdk/mistral` 4.0.98 (`tools.webSearch`,
  `webSearchPremium`) and `@ai-sdk/deepseek` 3.0.97 (`tools.webSearch`). `@openrouter/ai-sdk-provider`
  exposes search as a request plugin, not a tool; `@ai-sdk/openai-compatible` and Ollama have none.
  The per-request fee has no source in the catalogue: models.dev `cost` carries token prices only.
- **Result:** brands with a tool are as listed; which models of a brand accept it stays a profile
  flag (`webSearch`, L04) and is open for the smoke run. `web_search` is exposed only where the
  profile has it (`web-tools.test.ts`); the fee is unknown (L00 §1.6) until a price source exists,
  so U records none and the ledger row of purpose `tool` (Q9) is not written at M3.

### Not a numbered item: HTML to Markdown for `web_fetch` (breakdown §2.6)

- **Checked:** 2026-12-12, `turndown` 7.2.5 as pinned.
- **Evidence:** in Node it parses with its bundled DOM-less parser and makes no network request;
  `web-tools.test.ts` converts a page with a script, a style and a link offline under the egress
  guard.
- **Result:** turndown alone at M3 (L08 §5.10 note); defuddle and unpdf are not installed.

## M2

Items of `docs/plan/m2-work-breakdown.md` §5.4, checked 2026-12-11 on the pins of item 2.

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

### `m2-verify` items 2–8 (package D, provider-net)

| #   | Marker                                                                  | Document, line                           | Evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | Result                                                                    |
| --- | ----------------------------------------------------------------------- | ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| 2   | each `@ai-sdk/*` factory accepts and calls a custom `fetch`             | breakdown §5.4 item 2                    | `src/core/provider-net/sdk.ts` passes the funnel's `fetch` to all nine factories; `one-shot.test.ts` ("keeps the key in the auth header only") and `sdk.test.ts` (AC 9 rows) see every call of Anthropic, OpenAI, Google, xAI, Mistral, DeepSeek, OpenRouter, Ollama and custom arrive at the fake server with the key the funnel injected, which no factory holds (`PLACEHOLDER_KEY`). The egress guard would fail any call that bypassed it.                                                                          | Verified (package)                                                        |
| 3   | `providerOptions` keys per family                                       | L04 §5.6 (table and the paragraph below) | `sdk.test.ts` "L04 AC 9 (payload half)": the request body of each family carries the exact native parameter: `output_config.effort` + `thinking` (Anthropic effort), `thinking.budget_tokens`, `reasoning.effort` (OpenAI and xAI, Responses API), `generationConfig.thinkingConfig.thinkingLevel` / `thinkingBudget`, `thinking.type` (DeepSeek), `reasoning.effort` (OpenRouter), `think` (Ollama passthrough), `reasoning_effort` (custom via `openaiCompatible.reasoningEffort`). L04 §5.6 now lists the fragments. | Verified (package); vendor acceptance open (smoke)                        |
| 4   | list endpoints, auth headers and shapes per brand; OpenRouter key probe | L04 §5.5 line 510                        | `listing.test.ts`: Anthropic `GET /v1/models` with `x-api-key` + `anthropic-version: 2023-06-01`, paged by `after_id`; Google `GET /v1beta/models` with `x-goog-api-key` (never `?key=`); OpenAI, xAI, Mistral `GET {base}/models` (`/v1/models`), DeepSeek `GET /models`, with `Authorization: Bearer`; OpenRouter probe `GET /api/v1/key` with the key, public list without. Shapes are the Zod schemas of `listing-schemas.ts`.                                                                                      | Shapes as documented by the vendors; live check open (smoke)              |
| 5   | error bodies for `auth_failed` / `billing` / rate limits; header names  | L04 §5.10 line 751, §6                   | `error-map.ts` markers (`insufficient_quota`, `credit balance is too low`, `insufficient credits`, `insufficient_balance`, `context_length_exceeded`, `prompt is too long`, …) and `retry-hints.ts` (`retry-after-ms`, `retry-after`, `anthropic-ratelimit-*-reset`, `x-ratelimit-reset-requests/tokens`); `error-map.test.ts`, `retry.test.ts`. The SDK packages surface status, headers and body unchanged (`APICallError`), so the mapping applies to SDK calls too (`sdk-errors.ts`).                               | Implemented from vendor docs; live check open (smoke)                     |
| 6   | OpenRouter `usage.cost`; `/api/v1/key` fields                           | L04 line 760; L21 §5.3 step 4a           | `@openrouter/ai-sdk-provider` 3.1.0 parses `usage.cost` into `providerMetadata.openrouter.usage.cost` (dist `index.js` OpenRouterProviderMetadataSchema); provider-net requests usage accounting (`usage: { include: true }`) and stores it as `providerCostMicro` (`one-shot.test.ts`, L21 AC 5). `/api/v1/key` read as `data.limit` (nullable), `data.usage`, `data.limit_reset` (nullable) (`local.test.ts`).                                                                                                        | `usage.cost` verified (package); `/key` fields live check open (smoke)    |
| 7   | Ollama and LM Studio endpoints; Ollama OpenAI-compatible `think`        | L04 §5.7 line 568                        | `local.test.ts`, `listing.test.ts`: `/api/version`, `/api/tags`, `POST /api/show` (`capabilities`, `model_info.<arch>.context_length`), `POST /api/pull` NDJSON (`status`, `total`, `completed`, `error`), LM Studio `/api/v0/models` (`type`, `state`, `max_context_length`). `@ai-sdk/openai-compatible` passes unknown `providerOptions.ollama` keys into the body (dist `getArgs`), so `think` reaches Ollama's `/v1/chat/completions`; whether Ollama honours it there cannot be checked offline.                  | Adapter decided provisionally (L04 §5.7); `think` live check open (smoke) |
| 8   | cache writes by TTL                                                     | L21 §5.2 line 262                        | `@ai-sdk/anthropic` 4.0.119 puts the raw `usage` (with `cache_creation.ephemeral_5m_input_tokens` / `ephemeral_1h_input_tokens`) in `providerMetadata.anthropic.usage`; `usage-map.ts` splits `cacheWriteTokens` by it, unknown TTL → 5m (`one-shot.test.ts` "splits Anthropic cache writes by TTL").                                                                                                                                                                                                                   | Verified (package)                                                        |

### `m2-verify` item 3, detail of the unit half (package A): `providerOptions` keys per family under AI SDK 7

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
  and `effort.test.ts` (L04 AC 9) asserts each family and level. The integration half (the fake
  provider sees the same body) is row 3 of the table above.

### Not a numbered item: bundled plan list (`resources/plans.json`, L04 §2.8)

- **Checked:** 2026-12-11, claude.com/pricing: Claude Pro $20/month, Claude Max $100/month, Claude
  Ultra $200/month (monthly billing, US list price).
- **Result:** those three are in the file with `effectiveFrom` 2026-12-11. ChatGPT, Copilot and
  SuperGrok list prices could not be checked from this environment, so they are left out (L04 §2.8
  as edited: no guessed price).
