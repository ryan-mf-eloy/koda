import { constants } from 'node:fs';
import { open } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import * as z from 'zod';
import { parse } from 'smol-toml';
import {
  McpDraftSchema,
  type McpImportCandidate,
  type McpScope,
  type McpServerDraft,
} from '@koda/contracts/entities/mcp';
import { KodaError } from '../../kernel';
import type { McpLauncher } from '../ports';
import type { McpLauncherDeps } from './ports';
import { endpointUrl, sensitive, type ImportedValues } from './fields';
import { normalizeLaunch, runsShell } from './review';

const strings = z.record(z.string(), z.string()).default({});
const input = z.object({
  command: z.string().optional(),
  url: z.string().optional(),
  cwd: z.string().optional(),
  args: z.array(z.string()).max(512).default([]),
  env: strings,
  headers: strings,
  http_headers: strings,
});
const entries = z.record(z.string(), z.unknown()).default({});
const contents = z.object({
  mcpServers: entries,
  mcp_servers: entries,
  projects: z.record(z.string(), z.object({ mcpServers: entries })).default({}),
});
type Source = McpImportCandidate['source'];
type Staged = { view: McpImportCandidate; draft: McpServerDraft; values: ImportedValues };
type Create = (
  draft: McpServerDraft,
  values: ImportedValues,
  source: Source,
  signal: AbortSignal,
) => ReturnType<McpLauncher['createServer']>;
async function read(file: string) {
  const handle = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size > 1024 * 1024) return;
    const data = Buffer.alloc(stat.size + 1);
    const { bytesRead } = await handle.read(data, 0, data.length, 0);
    if (bytesRead !== stat.size) return;
    const text = data.subarray(0, bytesRead).toString('utf8');
    return contents.parse(file.endsWith('.toml') ? parse(text) : JSON.parse(text));
  } finally {
    await handle.close();
  }
}
function locations(d: McpLauncherDeps) {
  const projects = d.projects();
  const home = d.home;
  const desktop =
    process.platform === 'darwin'
      ? join(home, 'Library/Application Support')
      : process.platform === 'win32'
        ? (d.env.APPDATA ?? join(home, 'AppData/Roaming'))
        : (d.env.XDG_CONFIG_HOME ?? join(home, '.config'));
  const sources: [Source, string, McpScope][] = [];
  const workspace = { kind: 'workspace' } as const;
  sources.push(
    ['claude-user', join(home, '.claude.json'), workspace],
    ['claude-desktop', join(desktop, 'Claude/claude_desktop_config.json'), workspace],
    ['codex', join(home, '.codex/config.toml'), workspace],
    ['cursor-user', join(home, '.cursor/mcp.json'), workspace],
  );
  const scope = (id: string) => McpDraftSchema.shape.scope.parse({ kind: 'project', id });
  for (const p of projects)
    sources.push(
      ['claude-project', join(p.path, '.mcp.json'), scope(p.id)],
      ['cursor-project', join(p.path, '.cursor/mcp.json'), scope(p.id)],
    );
  return { sources, scope, projects };
}
function stage(
  d: McpLauncherDeps,
  source: Source,
  scope: McpScope,
  label: string,
  raw: unknown,
): Staged {
  const { url, command, cwd, args, env, headers, http_headers } = input.parse(raw);
  const merged = { ...headers, ...http_headers };
  const name = label
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '-')
    .replace(/^[^a-z0-9]+/, '')
    .slice(0, 40);
  const draft = McpDraftSchema.parse({
    name,
    scope,
    cwd,
    transport: url ? 'http' : 'stdio',
    url,
    launch: command ? { kind: 'binary', command } : undefined,
    args,
    env: Object.keys(env).map((key) => ({ key })),
    headers: Object.keys(merged).map((name) => ({ name })),
  });
  const flags: McpImportCandidate['flags'] = [];
  const launch = draft.launch && normalizeLaunch(draft.launch, args).launch;
  if (launch && launch.kind !== 'binary' && (!launch.version || launch.version === 'latest'))
    flags.push('unpinned');
  if (command && runsShell(command, args)) flags.push('runs-shell');
  if (command && /\.(bat|cmd)$/i.test(command)) flags.push('windows-shim');
  const secretArgs = args.flatMap((v, i) =>
    sensitive(v, d.redactor) || /^--(api[-_]?key|token|secret|password)$/i.test(args[i - 1] ?? '')
      ? [i]
      : [],
  );
  const secretUrl = url && (sensitive(url, d.redactor) || endpointUrl(url).username);
  if (secretArgs.length || secretUrl || Object.keys(env).length || Object.keys(merged).length)
    flags.push('has-secrets');
  const endpoint = url ? (secretUrl ? endpointUrl(url).origin + '/•••' : url) : (command ?? '');
  if (
    d.db.conn
      .prepare('SELECT 1 FROM mcp_servers WHERE scope_kind=? AND scope_id IS ? AND name=?')
      .get(scope.kind, scope.kind === 'workspace' ? null : scope.id, name)
  )
    flags.push('duplicate');
  const view = {
    id: d.ids.ulid(),
    source,
    name,
    scope,
    endpoint,
    args: args.map((v, i) => (secretArgs.includes(i) ? '•••' : v)),
    envKeys: Object.keys(env),
    flags,
  };
  return { view, draft, values: { env, headers: merged, secretArgs } };
}
export function createImports(d: McpLauncherDeps, create: Create) {
  const scans = new Map<string, Map<string, Staged>>();
  const scanImports: McpLauncher['scanImports'] = async (_, caller) => {
    const { sources, projects, scope } = locations(d);
    const views: McpImportCandidate[] = [];
    const staged = new Map<string, Staged>();
    function error(source: Source, target: McpScope) {
      if (views.length < 200)
        views.push({
          id: d.ids.ulid(),
          name: source,
          scope: target,
          source,
          endpoint: '',
          args: [],
          envKeys: [],
          flags: [],
          error: { key: 'mcp.import_parse_failed' },
        });
    }
    function add(source: Source, target: McpScope, rows: Record<string, unknown>) {
      for (const [key, raw] of Object.entries(rows)) {
        if (views.length >= 200) break;
        try {
          const item = stage(d, source, target, key, raw);
          views.push(item.view);
          staged.set(item.view.id, item);
        } catch {
          error(source, target);
        }
      }
    }
    for (const [source, path, target] of sources) {
      if (views.length >= 200) break;
      try {
        const rows = await read(path);
        if (!rows) continue;
        add(source, target, source === 'codex' ? rows.mcp_servers : rows.mcpServers);
        if (source === 'claude-user')
          for (const [root, value] of Object.entries(rows.projects)) {
            const p = projects.find((p) => resolve(p.path) === resolve(root));
            if (p) add('claude-project', scope(p.id), value.mcpServers);
          }
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== 'ENOENT') error(source, target);
      }
    }
    scans.set(caller.clientId, staged);
    d.clock.setTimer(600000, () => {
      if (scans.get(caller.clientId) === staged) scans.delete(caller.clientId);
    });
    return views;
  };
  const applyImport: McpLauncher['applyImport'] = async ({ candidates }, caller) => {
    const staged = scans.get(caller.clientId);
    scans.delete(caller.clientId);
    const selected = candidates.filter((c) => c.include);
    if (
      selected.length > 100 ||
      selected.some((c) => !staged?.has(c.id)) ||
      new Set(selected.map((c) => c.id)).size !== selected.length
    )
      throw new KodaError('mcp.import_parse_failed');
    const value = [];
    for (const item of selected) {
      const s = staged?.get(item.id);
      if (!s) throw new KodaError('mcp.import_parse_failed');
      const draft = s.draft;
      if (item.pinVersion && draft.launch) {
        const normalized = normalizeLaunch(draft.launch, draft.args ?? []);
        if (normalized.launch.kind !== 'binary') {
          draft.launch = { ...normalized.launch, version: item.pinVersion };
          draft.args = normalized.args;
        }
      }
      const values = {
        ...s.values,
        drop: !item.importSecrets,
        secretArgs: [...(s.values.secretArgs ?? []), ...(item.secretArgs ?? [])],
      };
      value.push(
        (await create(draft, values, s.view.source, caller.signal ?? new AbortController().signal))
          .value,
      );
    }
    return { value, changeSeq: d.feed.head() };
  };
  return { scanImports, applyImport, clear: () => scans.clear() };
}
