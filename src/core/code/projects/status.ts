import {
  GitCommitSchema,
  SourceControlStateSchema,
  type SourceControlView,
} from '@koda/contracts/entities/code';
import { toIso, KodaError } from '../../kernel';
import type { WorkingCopy } from '../ports';
import type { ProjectsDeps } from './ports';
import { commands, contained } from './shared';
import { executableHeader } from './reveal';
import { listNotes } from './notes';
import type { Catalog } from './catalog';

import { parseStatus, parseStats } from './parse-status';
export async function history(
  d: ProjectsDeps,
  w: WorkingCopy,
  signal?: AbortSignal,
  limit = 3,
  cursor?: string,
) {
  if (cursor && !/^\d{1,9}$/.test(cursor)) throw new KodaError('rpc.invalid_input');
  const offset = Number(cursor ?? 0);
  const raw = await commands(
    d,
    w.root,
    signal,
  )(
    [
      'log',
      '--no-ext-diff',
      '--no-textconv',
      '-z',
      '--format=%H%x00%an%x00%at%x00%B',
      '--skip=' + offset,
      '-n',
      String(limit + 1),
      '--',
    ],
    { acceptExit: [0, 128], maxBytes: 8388608 },
  );
  const lines = raw.data.split('\0'),
    items = [];
  for (let i = 0; i < lines.length - 1 && items.length < limit; i += 4) {
    items.push(
      GitCommitSchema.parse({
        sha: d.git.oid(lines[i] ?? '', w.format),
        author: d.redact(lines[i + 1] ?? '').slice(0, 1024),
        at: toIso(Number(lines[i + 2]) * 1000),
        message: d
          .redact(lines[i + 3] ?? '')
          .trimEnd()
          .slice(0, 65536),
      }),
    );
  }
  return { items, nextCursor: lines.length > limit * 4 + 1 ? String(offset + limit) : null };
}
async function stats(
  d: ProjectsDeps,
  signal: AbortSignal,
  run: ReturnType<typeof commands>,
  args: string[],
) {
  const { data } = await run(
    ['diff', '--no-ext-diff', '--no-textconv', '--numstat', '-z', ...args, '--'],
    { maxBytes: 16777216 },
  );
  return new Map(await parseStats(d.clock, data, signal));
}
export async function status(
  d: ProjectsDeps,
  c: Catalog,
  w: WorkingCopy,
  signal: AbortSignal,
  attach = false,
) {
  const run = commands(d, w.root, signal);
  const out = await run(
    [
      'status',
      '--porcelain=v2',
      '--branch',
      '--untracked-files=all',
      '--find-renames',
      '-z',
      ...(attach ? ['--ignored=matching'] : []),
    ],
    { maxBytes: 32 * 1024 * 1024 },
  );
  const s = await parseStatus(d.clock, out.data, signal);
  const tree = c.tree(w.worktreeId);
  const repo = c.row(w.repoId);
  const baseBranch = tree.base_branch;
  let base = '';
  if (s.head) {
    d.git.oid(s.head, w.format);
    for (const ref of [
      'refs/remotes/' + repo.remote_name + '/' + baseBranch,
      'refs/heads/' + baseBranch,
    ]) {
      d.git.validate(ref, 'ref');
      const result = await run(['merge-base', 'HEAD', ref], { acceptExit: [0, 1, 128] });
      if (!result.exitCode) {
        base = d.git.oid(result.text, w.format);
        if (!s.upstream)
          s.ahead = Number((await run(['rev-list', '--count', ref + '..HEAD', '--'])).text);
        break;
      }
    }
  }
  const staged = s.changes.some((v) => v.staged)
    ? await stats(d, signal, run, ['--cached'])
    : new Map<string, { added: number; removed: number }>();
  const unstaged = s.changes.some((v) => !v.staged && v.status !== 'untracked')
    ? await stats(d, signal, run, [])
    : new Map<string, { added: number; removed: number }>();
  const totals = base
    ? await stats(d, signal, run, [base])
    : new Map<string, { added: number; removed: number }>();
  let added = 0,
    removed = 0;
  for (const stat of totals.values()) {
    added += stat.added;
    removed += stat.removed;
  }
  const changes = s.changes.slice(0, 10000);
  const untracked = changes.filter((change) => change.status === 'untracked');
  for (const change of changes) {
    if (change.status !== 'untracked')
      Object.assign(change, (change.staged ? staged : unstaged).get(change.path));
  }
  // Bound open handles and buffers even for repositories full of generated files.
  for (let i = 0; i < untracked.length; i += 8) {
    signal.throwIfAborted();
    await Promise.all(
      untracked.slice(i, i + 8).map(async (change) => {
        try {
          const file = await contained(d, w.root, change.path);
          const st = await d.workspace.lstat(file);
          if (!st) return;
          if (st.kind !== 'file' || (st.mode & 0o111) !== 0) change.revealOnly = true;
          if (st.kind !== 'file' || st.size > 1048576 || st.nlink > 1) return;
          const bytes = Buffer.from(
            await d.workspace.readFile(file, { offset: 0, length: 1048577 }),
          );
          if (executableHeader(bytes)) change.revealOnly = true;
          if (bytes.length > 1048576 || bytes.includes(0)) return;
          let lines = Number(bytes.length > 0 && bytes.at(-1) !== 10);
          for (const byte of bytes) if (byte === 10) lines++;
          change.added = lines;
          added += lines;
        } catch {
          // Files can move or disappear between the Git listing and the read.
        }
      }),
    );
  }
  const state: SourceControlView & { pushed: boolean } = {
    ...SourceControlStateSchema.parse({
      worktreeId: w.worktreeId,
      branch: s.branch,
      baseBranch,
      ahead: s.ahead,
      behind: s.behind,
      changes,
      truncated: s.changes.length > changes.length,
      recentCommits: s.head ? (await history(d, w, signal)).items : [],
      notes: listNotes(d, w.worktreeId),
    }),
    pushed: s.upstream && s.ahead === 0,
  };
  return { state, added, removed, head: s.head, ignored: s.ignored };
}
