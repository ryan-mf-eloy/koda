# 05 — Agents

Create, configure and understand the agents. Owner: `features/agents`.

## Agents page (`/agents`)

- Header: title, count, a quiet "Skills" button (to the skill library) and the "New agent" primary
  button. Tabs: **Your agents** · **Templates**.
- **Your agents**: responsive grid of cards (min 340px). Card: large mascot (88px, live mood) on a
  soft halo of its colour, then a clear hierarchy: name + role as plain text, description (2 lines),
  one meta line (`ModelIcon` + model name · status dot + mood). The whole card opens the editor; a
  chat button appears on hover. Hover lifts the border to `line-strong`; calm mascots wake up and
  look at the pointer. Agents created in this session appear in the grid.
- **Templates**: category filter as a tab row (no counts); cards with a big mascot, name + role, an
  "Add" button that opens creation pre-filled, description and one meta line ("N skills: …").
- Empty: sleeping mascot, "No agents yet", "Create your first agent".

## Create (`/agents/new`)

Two-column page: form left (max 560px), live preview right (sticky card with the big mascot in the
chosen mood, name, role, and a fake first message "Hi, I'm Nova…").

Steps (Stepper at the top, Back / Next, can jump to any visited step):

1. **Start** — "Describe what this agent should do" (large textarea with example chips) or pick a
   template. A "Generate" button fills the next steps (simulated with a short thinking state).
2. **Identity** — name, role, description and a simple character picker: colour (fur), shape and
   accessory (`MascotPicker` with `preview={false}`) plus "Surprise me". The preview column on
   the right is the hero.
3. **Brain** — provider + model (cards with price/context), reasoning effort slider, instructions
   editor.
4. **Abilities** — tools (integrations with access level), skills (the skills the template brings
   as the agent's own, removable, then every library skill with a switch, on by default),
   knowledge (FileDrop + add link).
5. **Review** — summary of everything; "Create agent" → success state (mascot hops, toast) →
   navigates to the new agent's editor.

## Agent editor (`/agents/:agentId`)

Header: mascot, name (inline editable), role as muted text, a status line (dot + current
activity), and actions: "Chat",
"Duplicate", `⋯` (Export as template, Pause, Delete). A "Saved"/"Unsaved changes" indicator with
Save / Discard appears when the form is dirty.

Left: vertical section nav (sticky, 200px). Right: the section content (max 720px).

| Section          | Content                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Overview**     | Stats (messages, tasks done, tokens this week, cost), current activity, recent activity timeline with icons per kind.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| **Identity**     | Name, role, description. Character: a large hero preview (mascot follows the pointer, mood strip below to preview each mood), "Surprise me", then three choice rows — colour, shape, accessory. No eye choice.                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| **Instructions** | Markdown editor (mono, line numbers off, soft wrap) with Edit/Preview toggle, token count, "Improve with AI" button, and a collapsible "Tips" inset. Version history dropdown (3 mock versions).                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| **Model**        | Provider/model picker, effort slider (Low–Max with explanation of each), fallback model, temperature/advanced collapsed, context usage meter with "Compact at 90%" toggle.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| **Memory**       | Master toggle. Search + filter by kind (fact, preference, project, feedback). List of entries: title, content (2 lines), kind badge, source (you/agent), updated time, pin; actions edit/delete. "Add memory" dialog. Empty and disabled states.                                                                                                                                                                                                                                                                                                                                                                                                                 |
| **Knowledge**    | FileDrop zone, "Add link" input, list of items: type icon, name, location (mono, truncated), size, status (indexed ✓ / indexing with progress bar / failed with Retry), remove. Storage meter.                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| **Tools**        | Integrations as rows: brand glyph, name, account, access segmented control (Off / Read / Read & write), "Ask before acting" switch. Link to Integrations for ones not connected. MCP servers listed below with tool counts.                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| **Skills**       | Two groups. "{Name}'s own skills": the agent-specific skills as rows (title, one line of "When to use"), opening the skill editor; empty state with the agent's mascot and "New skill". "From the library": global and built-in skills with a green Switch each (off = listed in `disabledSkills`, a normal draft change saved with the Save bar) and an "N of M on" meta line. Search appears past 8 skills. Header actions: "Skill library" (to `/agents/skills`) and "New skill" (editor pre-scoped to this agent).                                                                                                                                           |
| **Routines**     | Cards: name, trigger chip (clock/bolt/webhook icon + label), instruction preview, last/next run, enable switch, Run now. "New routine" dialog: name, trigger type (Schedule with presets and custom cron + human-readable echo; Event with integration + event select; Webhook with generated URL and copy), instruction.                                                                                                                                                                                                                                                                                                                                        |
| **Artifacts**    | Toolbar: search, type filter, sort (recent, name, size, type), grid/list toggle. Grid tiles: a large soft-rounded tile with a miniature of the file's real content (see Artifact thumbnails), then name and one meta line "format · size · age" ("Word · 180 KB · 2h ago"); on hover the page lifts slightly, a checkbox appears top-left and Download + `⋯` top-right. List rows use a small version of the same miniature. Header action "New": a menu of tinted type tiles (document, slides, sheet, chart, image) that asks the agent to start one (simulated, toast). Bulk bar: select all, "N selected · size", Delete. Opens the artifact viewer (below). |
| **Storage**      | Usage: used vs limit, stacked bar by category (artifacts, knowledge, memory, cache/logs) with a list legend; states ok / near (≥80%, warning) / full (agent pauses writing outputs); "last cleaned", "Clear cache", "Manage artifacts". Limit: on/off, presets 1/5/10/25 GB or custom value + unit, resulting free space. Output folder: path, "Choose folder" (simulated), Reveal, reset to `~/Koda/agents/<name>`, "Only write inside this folder", extra folders with read-only / read & write.                                                                                                                                                               |
| **Permissions**  | Mode radio cards (Ask first, Auto-edit, Full access — with a warning, Plan only). Switches for "can send messages", "can spend money", "can delete files", "can publish" — each explains that Koda will still ask. Audience (Only me / Workspace / Anyone with the link).                                                                                                                                                                                                                                                                                                                                                                                        |
| **Danger zone**  | Reset memory, Archive, Delete (ConfirmDialog requiring the agent's name).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |

### Artifact thumbnails

`ArtifactThumbnail` (exported; `size="tile" | "row"`) draws a scaled-down, non-interactive, `aria-hidden` miniature of the artifact's own preview content (`services.agents.artifactContent`), cropped at the bottom with a soft fade:

- Document: first page on light paper (title, headings, paragraphs, tables). PDF: the same, with a quiet stack of pages behind when it has more than one.
- Spreadsheet: top-left corner of the first sheet on light paper: column letters, row numbers, header row, formatted values.
- Slides: the first slide at 16:9 with its title and opening points. Chart: the real stacked bars, title and legend.
- Image: the image itself, cover-fitted (cut-outs on a checkerboard). Code: first lines highlighted, with a gutter and file tab. Markdown: rendered. Web page: a small browser window with the page.
- Each type has a quiet tile tint (its hue from the token palette mixed at the theme's soft tint strength: low chroma on dark, pale on light) and, on tiles, a format mark (product logo for Word/Excel/PowerPoint/Google Docs/Sheets/Slides, else a neutral glyph).
- Performance: content is trimmed to what the crop shows, loaded once per artifact version and shared, and mounted only when the tile nears the viewport. Loading shows the bare tint; missing content shows the type glyph on the tint.

### Artifact viewer

Large dialog, exported from the feature index (`ArtifactViewer` controlled; or `openArtifact(artifact,
list?, options)` with `<ArtifactViewerHost />` mounted once). Header: name and "format · size ·
updated · by agent". Toolbar: prev/next with "n of total", open in conversation/task, download,
reveal in folder, rename, delete. ← / → browse, Esc closes. Content per type: spreadsheet (name
box + formula bar, column letters, row numbers, frozen header, number formats, selected cell with
arrow keys, sheet tabs), PDF (thumbnail rail, page x of y, zoom and fit), document (paginated
paper with headings, paragraphs, lists, tables), slides with a filmstrip, highlighted code,
rendered markdown, web page in a browser frame, filled chart, image (checkerboard for
transparency, dimensions, zoom and fit). Loading shows a `MascotLoader`; unsupported content shows
an error mascot with Download. Deleting (single or bulk) asks for confirmation with the space
freed, then a toast with Undo; storage usage updates.

## Skills

A skill is a reusable way of working an agent loads when its "When to use" line matches the work.

### Model

`Skill` (`domain/agent.ts`): `id`, `name` (slug, e.g. `release-notes`), `title`, `description`
(when to use, one or two sentences), `instructions` (markdown), `files` (`{ name, sizeBytes }`
reference material and scripts), `tools` (integration ids it needs), `scope: 'global' | 'agent'`,
`agentId` (owner when `scope` is `agent`), `source: 'built-in' | 'custom'`, `updatedAt`.

- **Global** skills form the workspace library; every agent can use them. **Built-in** ones ship
  with Koda, are global and read-only.
- **Agent** skills belong to one agent only.
- `Agent.skills` holds the agent's own skills (fixtures); `Agent.disabledSkills` lists library skills
  the agent has switched off. Effective skills = library minus `disabledSkills` + own skills
  (`effectiveSkills` in `features/agents/lib/skills.ts`).
- Names are slugs (`a-z`, `0-9`, single dashes, max 48). A library name is unique across all
  skills; an agent skill's name must differ from the library and from that agent's other skills, so
  two agents may own skills with the same name.
- Data: `services.skills.list()` returns built-in, global and every agent's skills. The session
  store (`useSkillsStore`) holds creates, edits, moves and deletes, and which skill the editor shows.
- Moves: promote an agent skill to the library, make a library skill specific to one agent (others
  lose it), move between agents, copy any skill to an agent to customise it (the copy is named
  `<name>-<agent>` and the agent switches the library version off), duplicate. A move into a name
  clash is refused with a toast; moves and deletes offer Undo.

### Skill library (`/agents/skills`)

Same catalogue language as Integrations. Header "Skills" with a one-line description; hero title,
one sentence and the "New skill" primary button; one wide rounded search; filter pills
**All · Global · By agent · Built-in**. Sections: "Global" (custom library skills), one per agent
that has its own skills (agent avatar + name as the heading, in team order), then "Built-in". Rows
are not boxed: a neutral skill tile, title, one line of "When to use", a quiet meta line ("Global ·
used by 5 agents", "Only Rune", "Built-in · used by every agent") and one action, "Open". Search
with no match or an empty filter shows a mascot and "New skill". Right panel: library and agent
skill counts, three steps on how agents use skills, recently edited skills. Palette: "Open skills",
"New skill".

### Skill editor (right drawer, 580px)

Header: tile, title, meta line. Fields: Title and Name side by side (the name follows the title as a
slug until edited; validated live after the first save attempt), "When to use" with a hint on
writing a good trigger line, Instructions (mono textarea that grows, Edit/Preview with the markdown
renderer, token estimate), "Available to" (SegmentedControl Every agent / One agent + agent
Combobox with avatars), "Tools it needs" (logo chips + "Add tool" menu, connected apps first),
Files (list + FileDrop). Footer: `⋯` (Duplicate, Copy to an agent ›, Move to the library or Make
specific to › / Move to another agent ›, Delete), Cancel, Save / Create skill. Built-in skills
open read-only (rendered instructions, tools, files) with "Duplicate to customise". Closing with
unsaved edits asks to discard. Delete confirms and names the agents that lose the skill.

## Agent Home panel (right panel in a dm)

Exported from the feature's index for chat to use. Tabs along the top: **Home · Tasks · Files · Settings**.

- **Home**: big avatar + name + status line; "Needs you" items first (amber), then In progress,
  Planned, Closed (collapsed, "Show 12 more"), each a compact task row with key, title, time. Then
  Routines with their trigger icon and next run, a compact storage line ("2.1 GB of 5 GB" with a
  meter and "Manage"), then Connected tools as logos.
- **Tasks**: this agent's tasks, filterable.
- **Files**: artifacts (thumbnails, open in the viewer) and knowledge.
- **Settings**: quick model/effort/permission switches and "Open full settings".

## Acceptance

- All editor sections are complete and interactive (local state), with dirty tracking.
- The mascot preview updates live while editing identity.
- Creating an agent end-to-end works visually, including the success moment.
- Loading states use `MascotLoader`, not spinners.
- Deleting artifacts lowers the storage usage, and Undo restores it.
