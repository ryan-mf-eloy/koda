/**
 * Workspace (L08 §5.7): the file system and processes seen by tools and rewind. `LocalWorkspace`
 * at M3; `SshWorkspace` and the remote-Core relay arrive with L24b (M10).
 */
export type * from './ports';
export { createLocalWorkspace, type LocalWorkspaceDeps } from './local/local-workspace';
export { rootsGuard, isWithin, insideGitDir, scopeError, type RootsGuardOptions } from './guard';
export { changedFileDigests } from './local/taint-files';
export { purgeTrash } from './local/tree-ops';
export { KILL_GRACE_MS, processGraceMs } from './local/process';
export { MAX_WHOLE_READ_BYTES, sha256Hex, writeAtomic } from './local/fs-ops';
export { allListeners, listeningSockets } from './local/listening';
export { fingerprintOf } from './fingerprint';
export {
  realpathDeep,
  openVerified,
  withDir,
  recheckDir,
  scopeRace,
  type Verified,
  type FsEnv,
} from './local/verified';
export { checkVersion } from './local/review';
export { parseGitignore, type IgnoreMatcher } from './local/gitignore';
export { POSIX_STREAM_SUPERVISOR } from './streaming/posix';
export { superviseRuntime } from './streaming/pipe';
