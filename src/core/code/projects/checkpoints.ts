import { mkdir, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { idSchema } from '@koda/contracts/schemas/ids';
import { KodaError } from '../../kernel';
import type { WorkingCopy, GitCheckpoints, GitCheckpoint } from '../ports';
import type { ProjectsDeps } from './ports';
import { commands, exclusive, located, paths } from './shared';
import { restore } from './restore';
import { changes } from './checkpoint-delta';
import { checkpointMessage } from './checkpoint-exclusions';
import { parseStatus } from './parse-status';

const maxFile = 10 * 1024 * 1024;
const day = 86400000;
export const checkpointRef =
  /^refs\/koda\/checkpoints\/ses_[0-9A-HJKMNP-TV-Z]{26}\/([0-9]+)-[0-9A-HJKMNP-TV-Z]{26}-(start|end)$/;

async function privateIndex<T>(d: ProjectsDeps, task: (index: string) => Promise<T>) {
  const parent = join(d.runTempRoot, 'checkpoints');
  await mkdir(parent, { recursive: true, mode: 0o700 });
  if ((await d.workspace.realpath(parent)) !== parent) throw new KodaError('code.path_denied');
  const dir = join(parent, d.ids.ulid());
  await mkdir(dir, { mode: 0o700 });
  try {
    return await task(join(dir, 'index'));
  } finally {
    await rm(dir, { force: true, recursive: true });
  }
}
async function copyIndex(d: ProjectsDeps, w: WorkingCopy, signal: AbortSignal, index: string) {
  const real = await commands(d, w.root, signal)(['rev-parse', '--git-path', 'index']);
  const file = resolve(w.root, real.text);
  const main = join(w.mainRoot, '.git');
  if (
    file !== join(main, 'index') &&
    !(
      file.startsWith(join(main, 'worktrees') + (d.workspace.platform === 'win32' ? '\\' : '/')) &&
      /[\\/]index$/.test(file)
    )
  )
    throw new KodaError('code.path_denied');
  if ((await d.workspace.realpath(file)) !== file) throw new KodaError('code.path_denied');
  if (await d.workspace.lstat(file))
    await writeFile(index, await d.workspace.readFile(file), { mode: 0o600, flag: 'wx', signal });
}
async function snapshot(d: ProjectsDeps, w: WorkingCopy, signal: AbortSignal, index: string) {
  await copyIndex(d, w, signal, index);
  const run = commands(d, w.root, signal, index);
  const listing = await run(
    [
      'status',
      '--porcelain=v2',
      '--ignored=matching',
      '--untracked-files=all',
      '--no-renames',
      '-z',
    ],
    { maxBytes: 32 * 1024 * 1024 },
  );
  const { changes, ignored } = await parseStatus(d.clock, listing.data, signal);
  const skipped: GitCheckpoint['skipped'] = [];
  const include: string[] = [];
  for (const { path, status } of changes) {
    if (status !== 'untracked') continue;
    signal.throwIfAborted();
    const file = located(d, w.root, path);
    const stat = file && (await d.workspace.lstat(file));
    if (file && !stat) continue;
    if (!stat || stat.kind === 'dir') {
      skipped.push({ path, size: null });
      continue;
    }
    if (stat.size > maxFile) skipped.push({ path, size: stat.size });
    else include.push(path);
  }
  await run(['add', '-u', '--']);
  if (include.length)
    await run(['add', '-A', '--pathspec-from-file=-', '--pathspec-file-nul'], paths(include));
  const treeSha = d.git.oid((await run(['write-tree'])).text, w.format);
  return { treeSha, skipped, excluded: ignored.concat(skipped.map((f) => f.path)) };
}
type LiveRow = {
  session_id: string;
  ref: string | null;
  end_ref?: string | null;
  end_tree_sha: string | null;
};
export function staleRefs(records: string, active: LiveRow[], now: number) {
  const live = new Set(active.flatMap((row) => [row.ref, row.end_ref]));
  const ends = new Set(
    active
      .filter((row) => !row.end_ref && row.end_tree_sha)
      .map((row) => row.session_id + ':' + row.end_tree_sha),
  );
  const stale = [];
  const count = new Map<string, number>();
  for (const line of records.split('\n').reverse()) {
    const [ref = '', oid = '', tree = ''] = line.split(' ');
    const match = checkpointRef.exec(ref);
    if (!match) continue;
    const session = ref.split('/')[3];
    const key = session + ':' + match[2];
    const n = (count.get(key) ?? 0) + 1;
    count.set(key, n);
    // Older checkpoints retained only an end tree. Preserve one ref for each such tree.
    if (match[2] === 'end' && ends.delete(session + ':' + tree)) continue;
    if (live.has(ref) || (n <= 200 && Number(match[1]) >= now - 30 * day)) continue;
    stale.push({ ref, oid });
  }
  return stale;
}
export async function prune(d: ProjectsDeps, w: WorkingCopy, signal: AbortSignal) {
  const run = commands(d, w.root, signal);
  const refs = await run([
    'for-each-ref',
    '--format=%(refname) %(objectname) %(tree)',
    'refs/koda/checkpoints/',
  ]);
  const rows = d.db.conn
    .prepare(
      "select session_id,ref,end_ref,end_tree_sha from checkpoints where kind='git' and pruned_at is null",
    )
    .all() as LiveRow[];
  for (const { ref, oid } of staleRefs(refs.text, rows, d.clock.now())) {
    await run(['update-ref', '-d', ref, d.git.oid(oid, w.format)]);
  }
}
export type RestoreInput = Parameters<GitCheckpoints['restoreCheckpoint']>[2] & {
  expectedConflictDigest?: string | undefined;
};
export function checkpoints(
  d: ProjectsDeps,
  resolveTree: (id: string) => WorkingCopy,
  lock = exclusive(),
) {
  return {
    async createCheckpoint(
      id: string,
      {
        sessionId,
        label,
        deadlineMs = 2000,
        signal,
      }: Parameters<GitCheckpoints['createCheckpoint']>[1],
    ) {
      idSchema('ses').parse(sessionId);
      const timer = new AbortController();
      const combined = signal ? AbortSignal.any([timer.signal, signal]) : timer.signal;
      const timeout = () => new KodaError('code.checkpoint_timeout');
      if (deadlineMs <= 0) throw timeout();
      const cancel = d.clock.setTimer(deadlineMs, () => timer.abort(timeout()));
      try {
        return await lock.run(id, () =>
          privateIndex(d, async (index) => {
            const w = resolveTree(id);
            const { treeSha, skipped, excluded } = await snapshot(d, w, combined, index);
            const run = commands(d, w.root, combined, index);
            const parent = await run(['rev-parse', '--verify', '--quiet', 'HEAD'], {
              acceptExit: [0, 1],
            });
            const commit = await run(
              [
                'commit-tree',
                treeSha,
                ...(parent.exitCode ? [] : ['-p', d.git.oid(parent.text, w.format)]),
                '-F',
                '-',
              ],
              {
                stdin: checkpointMessage(label, excluded),
                identity: {
                  id: d.ids.next('gpr'),
                  provider: 'local',
                  label: 'Koda',
                  authorName: 'Koda',
                  authorEmail: 'checkpoint@koda.invalid',
                  isDefault: false,
                  accountState: 'local',
                  signing: { kind: 'none' },
                },
              },
            );
            const ref =
              'refs/koda/checkpoints/' +
              sessionId +
              '/' +
              d.clock.now() +
              '-' +
              d.ids.ulid() +
              '-' +
              label.slice(4);
            const oid = d.git.oid(commit.text, w.format);
            try {
              await run(['update-ref', '--no-deref', ref, oid, '0'.repeat(treeSha.length)]);
            } catch (error) {
              // A timeout can race the child's acknowledgement of a successful ref update.
              if (combined.aborted) {
                await commands(d, w.root)(['update-ref', '--no-deref', '-d', ref, oid], {
                  acceptExit: [0, 1, 128],
                  timeoutMs: 1000,
                });
              }
              throw error;
            }
            return { ref, treeSha, skipped };
          }),
        );
      } catch (e) {
        if (timer.signal.aborted) throw timeout();
        throw e;
      } finally {
        cancel();
      }
    },
    async changedPaths(id: string, from: string, to: string) {
      return [...(await changes(d, resolveTree(id), from, to)).keys()];
    },
    async restoreCheckpoint(id: string, ref: string, input: RestoreInput) {
      if (!checkpointRef.test(ref)) throw new KodaError('rewind.no_checkpoint');
      return lock.run(id, () =>
        privateIndex(d, (index) => restore(d, resolveTree(id), ref, input, index)),
      );
    },
  } satisfies GitCheckpoints;
}
