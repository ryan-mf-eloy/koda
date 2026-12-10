# 14 — Inbox, onboarding and feedback

## Inbox (`/inbox`) — owner `features/inbox`

Everything that happened while you were away, most urgent first.

- Header: title, unread count, "Mark all as read", filter tabs: **All** · **Needs you** ·
  **Mentions** · **Finished** · **Failed**.
- Two-pane on wide windows: list (420px) + preview. On narrow, list only.
- Row (60px): agent avatar (`md`; a kind glyph when there is no agent), title (bold when unread), a
  one-line body led by a small kind glyph coloured by meaning (decision amber, finished green,
  failed red, others muted),
  time; hover actions: mark read, snooze, open.
- Preview: the item's content with the relevant action inline — a decision renders the decision box
  (same component style as chat), a finished task shows its summary and "Open conversation", a
  failure shows the error and "Retry".
- Keyboard: `J`/`K` move, `E` mark read, `Enter` open.
- Empty: a `success` mascot, "You're all caught up".

## Onboarding (`/welcome`, fullscreen, no shell) — owner `features/onboarding`

A short, friendly first run. Centred card (max 560px) on the frame background with a soft animated
backdrop of drifting mascots (very low contrast). Progress dots at the bottom, Skip at the top right.

1. **Welcome** — hero mascot waves (`success` mood), "Meet your team", one-line pitch, "Get started".
2. **Connect a model** — provider cards (Anthropic, OpenAI, Google, xAI, Ollama, Other); picking one
   reveals a key field or sign-in button; "Test" → success tick. "I'll do this later".
3. **Pick your first teammates** — starter teammates with mascots (multi-select, 3 preselected),
   each toggles with a little hop. They come from onboarding's own starter team
   (`services.onboarding.starterTeam()`, `StarterAgent`, copy under `onboarding:team.starters`);
   they are not templates and never appear in the Templates tab.
4. **Make it yours** — theme (Dark / Light / System previews) and language.
5. **Ready** — the chosen mascots gather in a row and look at the user; "Open Koda" → navigates to
   the first chat with a fade.

Transitions between steps: slide + fade 240ms; Back is always available.

## Toasts and feedback (design-system `Toast`)

- Bottom right, above the status bar. Tones: neutral, success, warning, danger, info. Optional
  action ("Undo", "View"). Auto-dismiss 4s (danger 8s), pause on hover.
- Destructive confirmations use `ConfirmDialog` and name the thing being destroyed.
- Long operations show inline progress where they happen, not a global spinner.
