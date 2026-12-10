# 13 — Settings

Owner: `features/settings`. Route `/settings/:section?` (default `general`).

Layout: section nav left (220px, with a search field that filters settings and highlights matches),
content right (max 680px). Each section is a list of **setting rows** — label + description on the
left, control on the right, min height 44px, hairline between rows — grouped in titled cards.

| Section               | Rows                                                                                                                                                                                                                                                                                                                                |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **General**           | Launch at login (switch) · Default landing page (select) · Send messages with (Enter / mod+Enter) · Confirm before closing with running agents · Default permission mode · Workspace folder (path + Change).                                                                                                                        |
| **Appearance**        | Theme (three preview cards: Dark, Light, System — live) · Density (Comfortable / Compact) · Interface font size (slider 12–15) · Chat width (Narrow / Comfortable / Wide) · Animate agents (switch) · Reduce motion (switch) · Usage shown as (used / remaining) · Status bar detail (compact / detailed) with a mini live preview. |
| **Language & region** | Language (English / Português (Brasil) — applies immediately) · Date format · Time format (12h / 24h) · Timezone.                                                                                                                                                                                                                   |
| **Notifications**     | Needs you · Agent finished · Agent failed · Mentions · Sounds · Do not disturb schedule · Badge the app icon. Each with a "Preview" action that fires a toast.                                                                                                                                                                      |
| **Shortcuts**         | Search field; grouped list (General, Navigation, Chat, Code) of action → `Kbd` keys, click to rebind (recording state: "Press keys…"), conflict warning, Reset all.                                                                                                                                                                 |
| **Providers**         | Summary of connected providers with status, link to the Models page.                                                                                                                                                                                                                                                                |
| **Integrations**      | Summary of connected integrations, link to Integrations.                                                                                                                                                                                                                                                                            |
| **Git**               | Default branch prefix · Commit author (name/email) · Sign commits · Auto-fetch interval · Create worktrees in (path) · Open PRs as draft · Co-author agent commits.                                                                                                                                                                 |
| **Privacy & data**    | Telemetry (switch, off by default, with what is collected) · Store conversations locally (path, size) · Export all data · Clear memory for all agents (danger) · Delete all data (danger, ConfirmDialog).                                                                                                                           |
| **About**             | Logo/mascot, version, "Check for updates" (simulated: checking → up to date), changelog link, licenses, GitHub repo, "Made open source".                                                                                                                                                                                            |

Changes apply immediately (no Save button), with a subtle "Saved" tick next to the changed row.
Theme, language, density, reduce motion and mascot animation are wired to `usePreferences` for real.

## Acceptance

- Switching theme and language updates the whole app instantly.
- Settings search filters rows across sections and shows an empty state.
