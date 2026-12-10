# 10 — Providers and models

Which AI providers are connected, which models are on, and which model does what.
Owner: `features/providers`.

## Page (`/providers`)

Header: title "Models", "Add provider". Tabs: **Providers** · **Models** · **Defaults**.

### Providers

Two-pane: provider list left (260px), detail right.

- List row: provider glyph, name, status dot (connected green / error red / not connected grey),
  number of enabled models.
- Detail:
  - Title row: glyph, name, status badge, plan ("Max 20x"), `⋯` (Remove).
  - **Connection** card: auth method segmented control where applicable (Subscription sign-in / API
    key / Local). API key field (masked `sk-…4f2a`, reveal, replace), optional base URL, "Test
    connection" → inline result (✓ "Connected · 182 ms" or ✗ with the error). Error state for
    OpenRouter: red inset "Invalid API key" + "Update key".
  - **Usage limits** card (when reported): each window as a Meter with reset time.
  - **Models** card: table — switch, name, slug (mono), tier badge (Flagship / Balanced / Fast /
    Local), context ("1M"), price in/out per MTok, capability glyphs (vision, tools, reasoning,
    audio, code, fast) with tooltips. "Refresh models".
  - Not connected (Google): centred explainer + key field + "Connect".
  - Local (Ollama): base URL, "Detected 2 models", "Pull a model" input.

### Models

All models across providers in one table with search, filter by provider / capability / tier,
sortable by price and context. Row click opens a side drawer: description, pricing, context,
capabilities, "Used by" agents, "Set as default for…".

### Defaults

Four cards: **Chat**, **Coding**, **Fast tasks**, **Titles & summaries** — each a model combobox with
the current choice, a one-line explanation, and estimated cost per 1M tokens. Below: "Fallback when a
limit is reached" (model picker + switch) and "Reasoning effort by default" (segmented).

## Add provider dialog

Grid of providers (glyph + name), including "OpenAI-compatible endpoint" and "Local (Ollama / LM
Studio)" → form (name, base URL, key) → test → done.

## Acceptance

- Enabling/disabling a model updates counts everywhere on the page.
- Every provider status (connected, error, not connected, local) has a designed state.
