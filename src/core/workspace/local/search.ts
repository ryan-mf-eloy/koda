import { promises as fsp } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { matchesGlob } from 'node:path';
import * as z from 'zod';
import { KodaError } from '../../kernel';
import type { SearchMatch, SearchOpts, StreamingSpawner } from '../ports';
import { loadIgnore, walk } from './list';

/**
 * `search` (L08 §5.7): ripgrep (`@vscode/ripgrep`, through P's spawner) when the workspace has it,
 * otherwise a walker over the same `.gitignore` subset as `listDir`. Both yield the ripgrep shape:
 * relative `/`-separated paths, 1-based lines, context lines as their own entries.
 */

const FALLBACK_WALK_CAP = 100_000;
const FALLBACK_FILE_MAX = 2 * 1024 * 1024;

const RgText = z.object({ text: z.string() }).partial();
const RgLine = z.object({
  type: z.enum(['match', 'context']),
  data: z.object({
    path: RgText,
    line_number: z.number().int().nullable().optional(),
    lines: RgText,
  }),
});

function toRel(root: string, path: string): string {
  const rel = path.startsWith(root) ? relative(root, path) : path;
  return rel.split(sep).join('/');
}

export function rgArgs(opts: SearchOpts): string[] {
  const args = ['--no-config', '--no-messages'];
  if (opts.mode === 'names') {
    args.push('--files', opts.caseSensitive ? '--glob' : '--iglob', opts.pattern);
    if (opts.glob) args.push('--glob', opts.glob);
    return [...args, '--', opts.root];
  }
  args.push(
    '--json',
    '--max-columns',
    '500',
    opts.caseSensitive ? '--case-sensitive' : '--ignore-case',
  );
  if (opts.contextLines > 0) args.push('--context', String(opts.contextLines));
  if (opts.glob) args.push('--glob', opts.glob);
  return [...args, '-e', opts.pattern, '--', opts.root];
}

/** Parses one line of ripgrep output into a match (or nothing for begin/end/summary lines). */
export function parseRgLine(opts: SearchOpts, line: string): SearchMatch | null {
  if (line.trim() === '') return null;
  if (opts.mode === 'names') return { path: toRel(opts.root, line.trim()) };
  let json: unknown;
  try {
    json = JSON.parse(line);
  } catch {
    return null;
  }
  const parsed = RgLine.safeParse(json);
  if (!parsed.success || parsed.data.data.path.text === undefined) return null;
  const { data } = parsed.data;
  const text = (data.lines.text ?? '').replace(/\r?\n$/, '');
  const match: SearchMatch = { path: toRel(opts.root, data.path.text ?? ''), text };
  if (typeof data.line_number === 'number') match.line = data.line_number;
  return match;
}

export async function* rgSearch(
  spawner: StreamingSpawner,
  rgPath: string,
  env: Readonly<Record<string, string>>,
  opts: SearchOpts,
  visible?: (name: string) => Promise<boolean>,
): AsyncIterable<SearchMatch> {
  const proc = await spawner.spawn({
    owner: 'tool',
    runId: null,
    stepId: null,
    command: rgPath,
    args: rgArgs(opts),
    cwd: opts.root,
    env,
    sandboxed: false,
    stdin: 'null',
  });
  const onAbort = () => proc.kill('SIGKILL');
  opts.signal?.addEventListener('abort', onAbort, { once: true });
  const decoder = new TextDecoder();
  let pending = '';
  let count = 0;
  try {
    for await (const chunk of proc.output) {
      pending += decoder.decode(chunk, { stream: true });
      const lines = pending.split('\n');
      pending = lines.pop() ?? '';
      for (const line of lines) {
        const match = parseRgLine(opts, line);
        if (!match || (visible && !(await visible(match.path)))) continue;
        yield match;
        count += 1;
        if (count >= opts.maxResults) return;
      }
    }
    const last = parseRgLine(opts, pending);
    if (last && count < opts.maxResults && (!visible || (await visible(last.path)))) yield last;
  } finally {
    opts.signal?.removeEventListener('abort', onAbort);
    proc.kill('SIGKILL');
  }
}

function compile(opts: SearchOpts): RegExp {
  try {
    return new RegExp(opts.pattern, opts.caseSensitive ? 'u' : 'iu');
  } catch {
    throw new KodaError('tool.invalid_input', { params: { reason: 'pattern' } });
  }
}

function globMatch(path: string, glob: string, caseSensitive: boolean): boolean {
  if (caseSensitive) return matchesGlob(path, glob) || matchesGlob(path, `**/${glob}`);
  const p = path.toLowerCase();
  const g = glob.toLowerCase();
  return matchesGlob(p, g) || matchesGlob(p, `**/${g}`);
}

/** The walker used when ripgrep is not available. `base` addresses the verified root. */
export async function* fallbackSearch(
  base: string,
  opts: SearchOpts,
  reviewed?: {
    visible(name: string): Promise<boolean>;
    read(name: string): Promise<Buffer>;
  },
): AsyncIterable<SearchMatch> {
  const regex = opts.mode === 'content' ? compile(opts) : null;
  const ignore = await loadIgnore(base);
  const { entries } = await walk(base, { depth: 64, hidden: true, ignore, cap: FALLBACK_WALK_CAP });
  let count = 0;
  for (const entry of entries) {
    if (opts.signal?.aborted) return;
    if (entry.kind !== 'file' || entry.name.split('/').includes('.git')) continue;
    if (opts.glob && !globMatch(entry.name, opts.glob, true)) continue;
    if (!regex) {
      if (!globMatch(entry.name, opts.pattern, opts.caseSensitive)) continue;
      if (reviewed && !(await reviewed.visible(entry.name))) continue;
      yield { path: entry.name };
      if ((count += 1) >= opts.maxResults) return;
      continue;
    }
    if (entry.size > FALLBACK_FILE_MAX) continue;
    const bytes = await (
      reviewed ? reviewed.read(entry.name) : fsp.readFile(join(base, entry.name))
    ).catch(() => null);
    if (!bytes || bytes.subarray(0, 8000).includes(0)) continue;
    const lines = bytes.toString('utf8').split(/\r?\n/);
    const emitted = new Set<number>();
    for (let i = 0; i < lines.length; i += 1) {
      if (!regex.test(lines[i] ?? '')) continue;
      const from = Math.max(0, i - opts.contextLines);
      const to = Math.min(lines.length - 1, i + opts.contextLines);
      for (let j = from; j <= to; j += 1) {
        if (emitted.has(j)) continue;
        emitted.add(j);
        yield { path: entry.name, line: j + 1, text: (lines[j] ?? '').slice(0, 500) };
        if (j === i && (count += 1) >= opts.maxResults) return;
      }
    }
  }
}
