import localPath, { posix } from 'node:path';
import { KodaError } from '../../kernel';
import { changedFileDigests, hostFileDigests, rootsGuard, type Workspace } from '../../workspace';
import type { buildGuardrails } from './guardrails';
import type { Kernel } from './types';

/** L02 §5.3. Hashing runs entirely outside the short write transactions. */
const BATCH_SIZE = 500;

/** The same file marks follow a native move or an observed shell write (L09 §5.15). */
export async function trackFileChanges(
  k: Pick<Kernel, 'db'>,
  guardrails: Pick<ReturnType<typeof buildGuardrails>, 'policy' | 'scope'>,
  runId: string,
  paths: readonly string[],
  /** Without a workspace, the files are of this computer. */
  { move, workspace }: { move?: { from: string; to: string }; workspace?: Workspace } = {},
): Promise<void> {
  if (paths.length === 0) return;
  const host = workspace?.target.kind === 'host' ? workspace.target.hostId : null;
  const row = k.db.conn.prepare('select agent_id, session_id from runs where id = ?').get(runId) as
    { session_id: string; agent_id: string } | undefined;
  if (!row) throw new KodaError('db.conflict');
  const sessionId = row.session_id;
  const taint = guardrails.policy.taint;
  if (!taint.needsFingerprints(sessionId, host)) return;
  const scope = guardrails.scope(runId, sessionId, row.agent_id);
  if (!scope) throw new KodaError('db.conflict');
  const { join, relative } = host === null ? localPath : posix;
  const guard = () =>
    rootsGuard({
      readRoots: [],
      writeRoots: scope.write,
      denylist: scope.denylist,
      caseInsensitive: scope.caseInsensitive,
    });
  // The workspace of a host looks at the scope of the run itself.
  const digests =
    workspace && host !== null
      ? hostFileDigests(workspace, paths, !!move)
      : changedFileDigests(paths, guard(), !!move);
  const files: { path: string; sha256: string; from?: string }[] = [];
  const flush = () => {
    if (!files.length) return;
    k.db.write((tx) => taint.filesChanged({ sessionId, runId, hostId: host, files }, tx));
    files.length = 0;
  };
  try {
    for await (const file of digests) {
      files.push(move ? { ...file, from: join(move.from, relative(move.to, file.path)) } : file);
      if (files.length === BATCH_SIZE) flush();
    }
  } finally {
    flush();
  }
}
