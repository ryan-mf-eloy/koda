import { posix } from 'node:path';
import type { SandboxFsConfig, SandboxProfile } from './ports';

/**
 * The profile is POSIX (bubblewrap, Seatbelt; also built on the desktop for an agentless SSH
 * host, §5.10), so its paths join with `/` whatever the host the Core runs on.
 */
const { join } = posix;

/**
 * The filesystem scope of a sandboxed process (L09 §5.10), as the four lists the library takes.
 * Reads are allowed by default outside the denies, which keeps the toolchain's system directories
 * (`/usr`, `/bin`, `/etc`, `/opt`, `/System`, `/nix/store`, Homebrew prefixes …) readable; the
 * home directory is denied as a whole and only the user toolchain paths, the git configuration,
 * the package caches and the profile's roots are read back, read-only unless a write root. The
 * denylist is denied for read and write in every one of them.
 */

/** User toolchain installs and package caches under `~`, read-only (§5.10, core3#13). */
export const HOME_TOOLCHAIN = [
  '.local/bin',
  '.nvm',
  '.volta',
  '.fnm',
  '.bun',
  '.deno',
  '.pyenv',
  '.rbenv',
  '.rustup',
  '.cargo/bin',
  'go/bin',
  '.sdkman',
  '.gitconfig',
  '.config/git',
  '.npm',
  '.cache/pip',
  '.cache/pnpm',
  'Library/Caches/pnpm',
  '.yarn/berry/cache',
  '.m2/repository',
  '.gradle/caches',
  'go/pkg/mod',
  '.cargo/registry',
] as const;

/** Paths under the toolchain reads that stay denied (the §5.9 credential row inside them). */
export const DENIED_INSIDE_TOOLCHAIN = ['.config/git/credentials'] as const;

/** Instruction files (§5.15 effect 2) and CI config (§5.10), relative to each write root. */
export const INSTRUCTION_PATHS = [
  'AGENTS.md',
  'CLAUDE.md',
  'GEMINI.md',
  '.cursorrules',
  '.cursor/rules',
  '.claude',
  '.agents',
  '.codex',
  '.github/copilot-instructions.md',
  '.github/workflows',
  '.gitlab-ci.yml',
  '.husky',
] as const;

/** Git internals that stay unwritable inside a writable gitdir (§5.9). */
export const GIT_PROTECTED = ['config', 'config.worktree', 'hooks', 'info'] as const;

export interface ProfileContext {
  home: string;
  /** Koda's data directories (this one and the other channels', §5.9 Koda row). */
  dataDirs: readonly string[];
  /** G's built-in denylist plus `guardrails.denylistExtra`, absolute and expanded. */
  denylist: readonly string[];
  /** Lists a directory's entries (`[]` when it does not exist); used for `<gitdir>/modules`. */
  listDir(path: string): readonly string[];
}

export function buildFsConfig(profile: SandboxProfile, ctx: ProfileContext): SandboxFsConfig {
  const runTemp = profile.runTempDir ? [profile.runTempDir] : [];
  const cache = profile.cacheDir ? [profile.cacheDir] : [];
  const denied = unique([
    ...ctx.dataDirs,
    ...ctx.denylist,
    ...DENIED_INSIDE_TOOLCHAIN.map((p) => join(ctx.home, p)),
    ...(profile.denyExtra ?? []),
  ]);
  const allowWrite = unique([...profile.writeRoots, ...runTemp, ...cache]);
  const allowRead = unique([
    ...HOME_TOOLCHAIN.map((p) => join(ctx.home, p)),
    ...profile.readRoots,
    ...(profile.readExtra ?? []),
    ...allowWrite,
  ]);
  const denyWrite = unique([
    ...denied,
    ...(profile.gitDirs ?? []).flatMap((gitDir) => gitProtected(gitDir, ctx)),
    ...(profile.allowInstructionWrites
      ? []
      : profile.writeRoots.flatMap((root) => INSTRUCTION_PATHS.map((p) => join(root, p)))),
  ]);
  return { denyRead: unique([ctx.home, ...denied]), allowRead, allowWrite, denyWrite };
}

/** `<gitdir>/{config,config.worktree,hooks,info}` and the same under every `modules/<name>`. */
function gitProtected(gitDir: string, ctx: ProfileContext): string[] {
  const out = GIT_PROTECTED.map((p) => join(gitDir, p));
  const modules = join(gitDir, 'modules');
  for (const name of ctx.listDir(modules)) {
    out.push(...gitProtected(join(modules, name), ctx));
  }
  return out;
}

/**
 * The per-worktree overlay caches (§5.10), exported through the package managers' variables; the
 * names are the L03 §5.5 agent-shell row. `CARGO_HOME/bin` is linked to the user's by the sandbox.
 */
export function cacheEnv(cacheDir: string): Record<string, string> {
  return {
    npm_config_cache: join(cacheDir, 'npm'),
    PIP_CACHE_DIR: join(cacheDir, 'pip'),
    GOMODCACHE: join(cacheDir, 'gomod'),
    CARGO_HOME: join(cacheDir, 'cargo'),
    GRADLE_USER_HOME: join(cacheDir, 'gradle'),
    YARN_CACHE_FOLDER: join(cacheDir, 'yarn'),
    PNPM_STORE_DIR: join(cacheDir, 'pnpm'),
    MAVEN_OPTS: `-Dmaven.repo.local=${join(cacheDir, 'm2')}`,
  };
}

function unique(paths: readonly string[]): string[] {
  return [...new Set(paths)];
}
