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
| **Notifications**     | Needs you · Agent finished · Agent failed · Mentions · Sounds · Do not disturb schedule · Badge the app icon · Escalate to devices. "Preview" asks the Core for a real test notification; the window shows none of its own.                                                                                                         |
| **Automations**       | Limits of runs · Wake this computer to run schedules, with its OS note · Address that the internet can reach and local port · Relay (off until M10, with its risk) · Webhooks at other services with state, details and Remove. Address, port, relay and wake change only on the computer that runs Koda.                           |
| **Shortcuts**         | Search field; grouped list (General, Navigation, Chat, Code) of action → `Kbd` keys, click to rebind (recording state: "Press keys…"), conflict warning, Reset all.                                                                                                                                                                 |
| **Providers**         | Summary of connected providers with status, link to the Models page.                                                                                                                                                                                                                                                                |
| **Integrations**      | Summary of connected integrations, link to Integrations. Accounts that Git profiles act through add a quiet line: "Acme: used by Acme — work".                                                                                                                                                                                      |
| **Git**               | Profiles (see below) · Default branch prefix · Auto-fetch interval · Create worktrees in (path) · Co-author agent commits · Open PRs as draft.                                                                                                                                                                                      |
| **Privacy & data**    | Telemetry (switch, off by default, with what is collected) · Store conversations locally (path, size) · Export all data · Clear memory for all agents (danger) · Delete all data (danger, ConfirmDialog).                                                                                                                           |
| **Tasks**             | Sources: the Linear teams and Jira projects whose issues are tasks (L17 §9). Add one from the list of the account, or by its id or key; see how its people and states map, choose what comes in and what Koda may write back.                                                                                                       |
| **About**             | Logo/mascot, version, "Check for updates" (simulated: checking → up to date), changelog link, licenses, GitHub repo, "Made open source".                                                                                                                                                                                            |

Changes apply immediately (no Save button), with a subtle "Saved" tick next to the changed row.
Theme, language, density, reduce motion and mascot animation are wired to `usePreferences` for real.

## Git profiles

A **Git profile** is who signs the work: a label ("Acme — work"), a service (GitHub, GitLab,
Bitbucket or Local only), the connected account of that service, author name and email, and signing
(none, SSH or GPG plus a key). Exactly one profile is the **default**. Each project uses its own pick
or the default (chosen in the project itself: code header and sidebar project menu); agents there commit, push and open pull
requests as it. Data: `@/shared/git-profiles` (store + pure rules), accounts from
`services.integrations.list()`, project counts from `services.code.repos()`.

**Profiles group** — the first group of Settings → Git, with one line under its title: profiles are
chosen per project; projects without a pick use the default. "Add profile" sits at the end of the
title line. Each profile is a row inside the group (no nested cards, no pills):

- service logo (`BrandIcon`; a neutral drive icon for Local only), label, plain "Default" on the default;
- `Name <email>` (email in mono) · account handle (or "Local only") · "Signed · SSH/GPG" when signing;
- "N projects" at the end (projects that follow the default count for it), then a `⋯` menu:
  Make default (not on the default), Duplicate, Remove;
- when the connected account is expired, rejected or no longer exists in the integration, a quiet
  warning line ("The GitHub account needs a new sign-in.") with a "Sign in again" link to Integrations.

Clicking a row opens the editor. With no profiles the group shows one sentence and "Add profile".
Settings search finds the group by "profile", "account", "author", "sign", "GitHub", "GitLab".

**Profile dialog** (add, edit and duplicate share it): Name → Service → Account (the service's
connected accounts, default first; with none, a note and a "Connect an account" link to Integrations;
hidden for Local only, which shows "Commits only" instead) → Author name and Author email (prefilled
from the user, and the email from the account when its handle is an email; the email follows the
account until the person types their own) → Sign commits with None / SSH / GPG, plus the key field.
Rules come from `validateProfile`: a taken name shows at once; the other messages appear under their
fields on the first Save, which stays disabled until they are fixed. Duplicate opens the dialog
prefilled with "<label> copy". Esc closes; focus returns to the row (or to the new profile's row).

**Removing** asks first. A profile used by projects asks where they move (a select of the remaining
profiles, the default preselected; moving to the default leaves them following it). Removing the
default asks which profile becomes the new default (its projects move there too). Removing the last
profile says projects will have none. After removing, a toast offers Undo; "Make default" does too.

**Stayed global** in Settings → Git: branch prefix, auto-fetch interval, worktree folder, co-author
agent commits, draft pull requests. The former global "Commit author" and "Sign commits" rows are
gone; they live in profiles.

## Acceptance

- Switching theme and language updates the whole app instantly.
- Settings search filters rows across sections and shows an empty state.
- Settings → Git lists the Git profiles; adding, editing, making default, duplicating and removing
  (with Undo) work, and removing a used or default profile asks where its projects go.
