/**
 * Simulated MCP handshake for the "Add MCP server" dialog. In the logic phase this is replaced by a
 * real `initialize` + `tools/list` round trip; the shapes stay the same.
 */

export type McpTransport = 'stdio' | 'http';

export interface McpDraft {
  name: string;
  transport: McpTransport;
  command: string;
  args: string;
  url: string;
  env: { id: string; key: string; value: string }[];
}

export interface DiscoveredTool {
  name: string;
  description: string;
}

export type McpTestResult =
  { ok: true; tools: DiscoveredTool[]; latencyMs: number } | { ok: false; error: string };

export const emptyDraft = (): McpDraft => ({
  name: '',
  transport: 'stdio',
  command: '',
  args: '',
  url: '',
  env: [{ id: 'env-0', key: '', value: '' }],
});

/** Server names must be short, lowercase identifiers. */
export function isValidServerName(name: string): boolean {
  return /^[a-z0-9][a-z0-9-_]{0,39}$/.test(name.trim());
}

export function isValidUrl(url: string): boolean {
  try {
    const parsed = new URL(url.trim());
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

/** Whether the draft has everything needed to test or save. */
export function isDraftComplete(draft: McpDraft): boolean {
  if (!isValidServerName(draft.name)) return false;
  return draft.transport === 'stdio' ? draft.command.trim().length > 0 : isValidUrl(draft.url);
}

/** What the table shows in the endpoint column. */
export function draftEndpoint(draft: McpDraft): string {
  return draft.transport === 'stdio'
    ? [draft.command.trim(), draft.args.trim()].filter(Boolean).join(' ')
    : draft.url.trim();
}

const toolSets: { match: RegExp; tools: DiscoveredTool[] }[] = [
  {
    match: /postgres|sql|db/i,
    tools: [
      { name: 'query', description: 'Run a read-only SQL query' },
      { name: 'list_tables', description: 'List tables in a schema' },
      { name: 'describe_table', description: 'Columns, types and indexes' },
    ],
  },
  {
    match: /git|repo/i,
    tools: [
      { name: 'git_status', description: 'Working tree status' },
      { name: 'git_diff', description: 'Diff against a ref' },
      { name: 'git_log', description: 'Commit history' },
      { name: 'git_commit', description: 'Create a commit' },
    ],
  },
  {
    match: /browser|playwright|puppeteer/i,
    tools: [
      { name: 'browser_navigate', description: 'Open a URL' },
      { name: 'browser_click', description: 'Click an element' },
      { name: 'browser_snapshot', description: 'Accessibility snapshot of the page' },
    ],
  },
];

const genericTools: DiscoveredTool[] = [
  { name: 'search', description: 'Full-text search' },
  { name: 'fetch', description: 'Read one item by id' },
  { name: 'list', description: 'List recent items' },
  { name: 'create', description: 'Create a new item' },
];

/** Deterministic fake handshake result for a draft. */
export function simulateMcpTest(draft: McpDraft): McpTestResult {
  if (draft.transport === 'http' && !isValidUrl(draft.url)) {
    return { ok: false, error: 'Invalid URL' };
  }
  if (/fail|broken/i.test(draft.command + draft.url)) {
    return { ok: false, error: 'Process exited with code 1 before initialize' };
  }
  const haystack = `${draft.name} ${draft.command} ${draft.args} ${draft.url}`;
  const tools = toolSets.find((set) => set.match.test(haystack))?.tools ?? genericTools;
  const latencyMs = 80 + ((draft.name.length * 37) % 160);
  return { ok: true, tools, latencyMs };
}

export interface McpLogLine {
  /** Seconds before now. */
  secondsAgo: number;
  level: 'info' | 'error';
  text: string;
}

/** Recent log lines for a server (simulated from its state). */
export function buildMcpLog(server: {
  name: string;
  transport: McpTransport;
  endpoint: string;
  status: 'running' | 'stopped' | 'error';
  toolCount: number;
  error?: string;
}): McpLogLine[] {
  const start: McpLogLine[] = [
    {
      secondsAgo: 64,
      level: 'info',
      text:
        server.transport === 'stdio'
          ? `spawn ${server.endpoint}`
          : `connect ${server.endpoint} (streamable http)`,
    },
    { secondsAgo: 63, level: 'info', text: '→ initialize { protocolVersion: "2025-06-18" }' },
  ];
  if (server.status === 'error') {
    return [
      ...start,
      { secondsAgo: 62, level: 'error', text: `← ${server.error ?? 'connection failed'}` },
      { secondsAgo: 32, level: 'info', text: 'retrying in 30s (attempt 2 of 3)' },
      { secondsAgo: 31, level: 'info', text: '→ initialize' },
      { secondsAgo: 30, level: 'error', text: `← ${server.error ?? 'connection failed'}` },
      { secondsAgo: 1, level: 'error', text: 'giving up after 3 attempts' },
    ];
  }
  const lines: McpLogLine[] = [
    ...start,
    { secondsAgo: 62, level: 'info', text: `← initialized (${server.name})` },
    { secondsAgo: 62, level: 'info', text: `→ tools/list` },
    { secondsAgo: 61, level: 'info', text: `← ${server.toolCount} tools` },
  ];
  if (server.status === 'stopped') {
    lines.push({ secondsAgo: 5, level: 'info', text: 'stopped by user' });
  }
  return lines;
}
