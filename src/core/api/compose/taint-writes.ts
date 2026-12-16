import { join, relative } from 'node:path';
import { KodaError } from '../../kernel';
import { changedFileDigests, rootsGuard } from '../../workspace';
import type { buildGuardrails } from './guardrails';
import type { Kernel } from './types';

/** L02 §5.3. Hashing runs entirely outside the short write transactions. */
const BATCH_SIZE = 500;

/** The same local file marks follow a native move or an observed shell write (L09 §5.15). */
export async function trackFileChanges(
  k: Pick<Kernel, 'db'>,
  guardrails: Pick<ReturnType<typeof buildGuardrails>, 'policy' | 'scope'>,
  runId: string,
  paths: readonly string[],
  move?: { from: string; to: string },
): Promise<void> {
  if (paths.length === 0) return;
  const row = k.db.conn.prepare('select agent_id, session_id from runs where id = ?').get(runId) as
    { session_id: string; agent_id: string } | undefined;
  if (!row) throw new KodaError('db.conflict');
  const sessionId = row.session_id;
  const taint = guardrails.policy.taint;
  if (!taint.needsFingerprints(sessionId, null)) return;
  const scope = guardrails.scope(runId, sessionId, row.agent_id);
  if (!scope) throw new KodaError('db.conflict');
  const guard = rootsGuard({
    readRoots: [],
    writeRoots: scope.write,
    denylist: scope.denylist,
    caseInsensitive: scope.caseInsensitive,
  });
  const files: { path: string; sha256: string; from?: string }[] = [];
  const flush = () => {
    if (!files.length) return;
    k.db.write((tx) => taint.filesChanged({ sessionId, runId, hostId: null, files }, tx));
    files.length = 0;
  };
  try {
    for await (const file of changedFileDigests(paths, guard, !!move)) {
      files.push(move ? { ...file, from: join(move.from, relative(move.to, file.path)) } : file);
      if (files.length === BATCH_SIZE) flush();
    }
  } finally {
    flush();
  }
}
