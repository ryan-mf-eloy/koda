# 09 — Integrations

Connect the tools agents can use. Owner: `features/integrations`.

## Page (`/integrations`)

- Header: title, "Add MCP server" (secondary), search.
- Tabs: **All** · **Connected** (count) · **MCP servers**.
- Left rail (180px) inside the page: categories — All, Code, Communication, Productivity, Project
  management, Data, Design — with counts.
- **Connected** strip at the top (when any): compact cards with a green dot, account name and the
  agents using it (avatar stack).
- **Catalog grid** (min 260px cards): brand glyph in a soft square, name, category, one-line
  description, footer with status: "Connect" button, or "Connected" badge + "Manage", or
  "Needs attention" (amber) + "Fix". Popular ones carry a small tag.

Sample catalog: GitHub, GitLab, Linear, Jira, Slack, Discord, Gmail, Google Calendar, Google Drive,
Notion, Figma, Sentry, Vercel, Postgres, Stripe, Telegram, Webhooks.

## Integration detail (drawer)

- Header: glyph, name, status badge, account ("acme · maya@acme.dev"), Disconnect.
- **Permissions**: scopes as rows with switch, label and description ("Read repositories", "Open
  pull requests", "Merge pull requests" — the risky ones marked).
- **Agents**: which agents may use it, each with access level (Off / Read / Read & write) and
  "Ask before acting".
- **Activity**: last 5 tool calls (agent, action, time, result glyph).

## Connect flow (dialog)

1. What Koda will be able to do (scope list) + "Continue with GitHub" (OAuth) or API key field,
   depending on the integration.
2. Connecting state (spinner, "Waiting for GitHub…", Cancel).
3. Success: check animation, "Choose which agents can use it" quick picker, Done.

Needs-attention variant: "The token expired" with "Reconnect".

## MCP servers tab

Table: status dot, name, transport (stdio / http), endpoint (mono, truncated), tools count, switch,
`⋯`. Errors show inline in red with "View log". "Add MCP server" dialog: name, transport segmented
control, command + args or URL, environment variables (key/value rows), "Test connection" (simulated
→ lists discovered tools).

## States

Search with no results: "No integration called “x”" + "Request it" / "Add as MCP server".

## Acceptance

- Connect and disconnect update the card state immediately with a toast.
- Filtering by category and search combine.
