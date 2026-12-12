import { createHash } from 'node:crypto';
import { dirname, isAbsolute } from 'node:path';
import { KodaError, type Clock } from '../../kernel';
import { createLocalWorkspace, rootsGuard, type Workspace } from '../../workspace';
import type { RewindFiles } from '../runs/ports';

/**
 * The workspace side of a preimage restore (L06 §5.13 step 4; S2), over T's `Workspace` and L02's
 * blobs. Every path goes through the workspace's own checks (L09 §5.9 steps 4–6: handle
 * re-resolution, `O_NOFOLLOW`, temp-and-rename) under a guard for that one path's directory
 * (`workspaceFor`), so a symlink swapped in since the run cannot send the write elsewhere, the
 * denylist still applies and nothing inside `.git` is written. A path the run created is moved to
 * Koda's trash, not unlinked. A preimage blob is checked against its content address before it
 * is written back.
 */

/** The members of `Workspace` a restore uses. */
export type RestoreWorkspace = Pick<Workspace, 'lstat' | 'readFile' | 'writeFileAtomic' | 'trash'>;

export interface WorkspaceRewindDeps {
  /** A workspace whose guard allows writing `path` and nothing outside its directory. */
  workspaceFor(path: string): RestoreWorkspace;
  /** The bytes of a stored blob (`blb_<sha256>`), or null when it is missing. */
  readBlob(blobId: string): Promise<Uint8Array | null>;
}

const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

/** A non-file at a recorded path: never equal to a recorded sha256, so it is a conflict. */
const NOT_A_FILE = 'not-a-file';

export function workspaceRewindFiles(deps: WorkspaceRewindDeps): RewindFiles {
  return {
    async currentSha256(path) {
      const ws = deps.workspaceFor(path);
      const stat = await ws.lstat(path);
      if (!stat) return null;
      if (stat.kind !== 'file') return NOT_A_FILE;
      return sha256(await ws.readFile(path));
    },
    async restore(path, blobId, mode) {
      const ws = deps.workspaceFor(path);
      if (blobId === null) {
        if (await ws.lstat(path)) await ws.trash(path);
        return;
      }
      const bytes = await deps.readBlob(blobId);
      if (!bytes) throw new KodaError('storage.blob_missing', { params: { id: blobId } });
      if (`blb_${sha256(bytes)}` !== blobId) {
        throw new KodaError('storage.blob_corrupt', { params: { id: blobId } });
      }
      await ws.writeFileAtomic(path, bytes, mode === null ? {} : { mode: mode & 0o777 });
    },
  };
}

export interface LocalRewindDeps {
  clock: Clock;
  /** Fresh hex suffix for temp files and trash entries (injected randomness). */
  token: () => string;
  /** `<data dir>/trash` (L02 §5.1): where a path the run created goes. */
  trashDir: string;
  /** G's built-in denylist plus `guardrails.denylistExtra`, realpathed (L09 §5.9). */
  denylist: () => readonly string[];
  caseInsensitive: boolean;
  readBlob: WorkspaceRewindDeps['readBlob'];
}

/**
 * The local target: a `LocalWorkspace` per restored path whose only root is that path's
 * directory (file tools record realpaths, so the directory is where the run wrote). A relative
 * path is refused before any `fs` call.
 */
export function localRewindFiles(deps: LocalRewindDeps): RewindFiles {
  return workspaceRewindFiles({
    readBlob: deps.readBlob,
    workspaceFor(path) {
      if (!isAbsolute(path)) {
        throw new KodaError('guardrail.outside_scope', { detail: 'rewind path is not absolute' });
      }
      const dir = dirname(path);
      return createLocalWorkspace({
        guard: rootsGuard({
          readRoots: [dir],
          writeRoots: [dir],
          denylist: deps.denylist(),
          caseInsensitive: deps.caseInsensitive,
        }),
        clock: deps.clock,
        token: deps.token,
        trashDir: deps.trashDir,
        sandbox: 'not_applicable',
      });
    },
  });
}
