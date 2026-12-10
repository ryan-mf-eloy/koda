# 05 — Agents

Create, configure and understand the agents. Owner: `features/agents`.

## Agents page (`/agents`)

- Header: title, count, "New agent" primary button. Tabs: **Your agents** · **Templates**.
- **Your agents**: responsive grid of cards (min 280px). Card: mascot (`xl`, live mood), name, role
  tag, description (2 lines), then a meta row: model name, status label, context ring. Footer row:
  "Chat" and "Configure". Hover lifts the border to `line-strong`; the mascot reacts (looks at the
  pointer).
- **Templates**: category filter (All, Engineering, Research, Product, Design, Operations,
  Personal) as a pill tab row; cards with mascot, name, role, description, skill tags and an "Add"
  button that opens creation pre-filled.
- Empty: sleeping mascot, "No agents yet", "Create your first agent".

## Create (`/agents/new`)

Two-column page: form left (max 560px), live preview right (sticky card with the big mascot in the
chosen mood, name, role, and a fake first message "Hi, I'm Nova…").

Steps (Stepper at the top, Back / Next, can jump to any visited step):

1. **Start** — "Describe what this agent should do" (large textarea with example chips) or pick a
   template. A "Generate" button fills the next steps (simulated with a short thinking state).
2. **Identity** — name, role, description, `MascotPicker` (shape, color, eyes, shuffle).
3. **Brain** — provider + model (cards with price/context), reasoning effort slider, instructions
   editor.
4. **Abilities** — tools (integrations with access level), skills (toggle list), knowledge
   (FileDrop + add link).
5. **Review** — summary of everything; "Create agent" → success state (mascot hops, toast) →
   navigates to the new agent's editor.

## Agent editor (`/agents/:agentId`)

Header: mascot (`lg`), name (inline editable), role tag, mood badge, and actions: "Chat",
"Duplicate", `⋯` (Export as template, Pause, Delete). A "Saved"/"Unsaved changes" indicator with
Save / Discard appears when the form is dirty.

Left: vertical section nav (sticky, 200px). Right: the section content (max 720px).

| Section          | Content                                                                                                                                                                                                                                                                                                                   |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Overview**     | Stats (messages, tasks done, tokens this week, cost), current activity, recent activity timeline with icons per kind.                                                                                                                                                                                                     |
| **Identity**     | Name, role, description, MascotPicker with live preview in each mood (mood strip to preview).                                                                                                                                                                                                                             |
| **Instructions** | Markdown editor (mono, line numbers off, soft wrap) with Edit/Preview toggle, token count, "Improve with AI" button, and a collapsible "Tips" inset. Version history dropdown (3 mock versions).                                                                                                                          |
| **Model**        | Provider/model picker, effort slider (Low–Max with explanation of each), fallback model, temperature/advanced collapsed, context usage meter with "Compact at 90%" toggle.                                                                                                                                                |
| **Memory**       | Master toggle. Search + filter by kind (fact, preference, project, feedback). List of entries: title, content (2 lines), kind badge, source (you/agent), updated time, pin; actions edit/delete. "Add memory" dialog. Empty and disabled states.                                                                          |
| **Knowledge**    | FileDrop zone, "Add link" input, list of items: type icon, name, location (mono, truncated), size, status (indexed ✓ / indexing with progress bar / failed with Retry), remove. Storage meter.                                                                                                                            |
| **Tools**        | Integrations as rows: brand glyph, name, account, access segmented control (Off / Read / Read & write), "Ask before acting" switch. Link to Integrations for ones not connected. MCP servers listed below with tool counts.                                                                                               |
| **Skills**       | Toggle list with name (mono), description, source badge (built-in / library / agent-made). "Browse library" and "New skill" actions.                                                                                                                                                                                      |
| **Routines**     | Cards: name, trigger chip (clock/bolt/webhook icon + label), instruction preview, last/next run, enable switch, Run now. "New routine" dialog: name, trigger type (Schedule with presets and custom cron + human-readable echo; Event with integration + event select; Webhook with generated URL and copy), instruction. |
| **Artifacts**    | Grid/list toggle. Items: kind icon, title, summary, updated, size; open (preview drawer), download, delete.                                                                                                                                                                                                               |
| **Permissions**  | Mode radio cards (Ask first, Auto-edit, Full access — with a warning, Plan only). Switches for "can send messages", "can spend money", "can delete files", "can publish" — each explains that Koda will still ask. Audience (Only me / Workspace / Anyone with the link).                                                 |
| **Danger zone**  | Reset memory, Archive, Delete (ConfirmDialog requiring the agent's name).                                                                                                                                                                                                                                                 |

## Agent Home panel (right panel in a dm)

Exported from the feature's index for chat to use. Tabs along the top: **Home · Tasks · Files · Settings**.

- **Home**: big avatar + name + status line; "Needs you" items first (amber), then In progress,
  Planned, Closed (collapsed, "Show 12 more"), each a compact task row with key, title, time. Then
  Routines with next run. Then Connected tools as glyphs.
- **Tasks**: this agent's tasks, filterable.
- **Files**: artifacts and knowledge.
- **Settings**: quick model/effort/permission switches and "Open full settings".

## Acceptance

- All editor sections are complete and interactive (local state), with dirty tracking.
- The mascot preview updates live while editing identity.
- Creating an agent end-to-end works visually, including the success moment.
