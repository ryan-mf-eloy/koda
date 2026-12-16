import { constants } from 'node:fs';
import { open } from 'node:fs/promises';
import { join } from 'node:path';
import * as z from 'zod';
import { parse } from 'smol-toml';
import {
  McpDraftSchema,
  type McpImportCandidate,
  type McpScope,
} from '@koda/contracts/entities/mcp';
import type { McpLauncherDeps } from './ports';
const entries = z.record(z.string(), z.unknown()).default({});
const contents = z.object({
  mcpServers: entries,
  mcp_servers: entries,
  projects: z.record(z.string(), z.object({ mcpServers: entries })).default({}),
});
type Source = McpImportCandidate['source'];
export async function read(file: string) {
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
export function locations(d: McpLauncherDeps) {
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
