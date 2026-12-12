import { describe, expect, it } from 'vitest';
import { buildFsConfig, cacheEnv, HOME_TOOLCHAIN, INSTRUCTION_PATHS } from './profile';
import type { SandboxProfile } from './ports';

const HOME = '/home/u';
const WT = '/home/u/src/app';
const ctx = {
  home: HOME,
  dataDirs: ['/home/u/.config/Koda', '/home/u/.config/Koda Dev'],
  denylist: ['/home/u/.ssh', '/home/u/.aws', '/etc/shadow'],
  listDir: (path: string) => (path === `${WT}/.git/modules` ? ['sub'] : []),
};
const profile: SandboxProfile = {
  readRoots: ['/home/u/src'],
  writeRoots: [WT],
  proxyPort: 4000,
  runTempDir: '/tmp/koda-run/run_1',
  cacheDir: '/tmp/koda-run/cache/wtr_1',
  gitDirs: [`${WT}/.git`],
};

describe('sandbox profile (L09 §5.10)', () => {
  it('L09 AC 26: denies the home directory and the denylist for read, reading back only toolchain and roots', () => {
    const config = buildFsConfig(profile, ctx);
    expect(config.denyRead).toEqual(
      expect.arrayContaining([
        HOME,
        '/home/u/.ssh',
        '/home/u/.aws',
        '/etc/shadow',
        ...ctx.dataDirs,
      ]),
    );
    expect(config.allowRead).toEqual(
      expect.arrayContaining(['/home/u/src', WT, '/home/u/.npm', '/home/u/.gitconfig']),
    );
    expect(config.allowRead).toHaveLength(HOME_TOOLCHAIN.length + 4);
    // Nothing under the denylist is read back; git credentials stay denied inside ~/.config/git.
    expect(config.allowRead.some((p) => p.startsWith('/home/u/.ssh'))).toBe(false);
    expect(config.denyRead).toContain('/home/u/.config/git/credentials');
  });

  it('L09 AC 45: writes only to the write roots, the run temp dir and the overlay cache', () => {
    const config = buildFsConfig(profile, ctx);
    expect(config.allowWrite).toEqual([WT, '/tmp/koda-run/run_1', '/tmp/koda-run/cache/wtr_1']);
    expect(config.allowWrite).not.toContain('/home/u/.npm');
    expect(config.allowWrite).not.toContain('/home/u/.m2/repository');
  });

  it('L09 AC 45: denies writes to instruction files, CI config and git internals (submodules too)', () => {
    const config = buildFsConfig(profile, ctx);
    for (const p of INSTRUCTION_PATHS) expect(config.denyWrite).toContain(`${WT}/${p}`);
    expect(config.denyWrite).toEqual(
      expect.arrayContaining([
        `${WT}/AGENTS.md`,
        `${WT}/.github/workflows`,
        `${WT}/.git/config`,
        `${WT}/.git/config.worktree`,
        `${WT}/.git/hooks`,
        `${WT}/.git/info`,
        `${WT}/.git/modules/sub/config`,
        `${WT}/.git/modules/sub/hooks`,
      ]),
    );
    // The rest of the gitdir stays writable so `git commit` works.
    expect(config.denyWrite).not.toContain(`${WT}/.git`);
    expect(config.denyWrite).not.toContain(`${WT}/.git/objects`);
  });

  it('L09 AC 45: an approved persistent_instructions call may write the instruction files once', () => {
    const config = buildFsConfig({ ...profile, allowInstructionWrites: true }, ctx);
    expect(config.denyWrite).not.toContain(`${WT}/AGENTS.md`);
    expect(config.denyWrite).toContain(`${WT}/.git/hooks`);
  });

  it('adds sandboxReadExtra and denylistExtra', () => {
    const config = buildFsConfig(
      { ...profile, readExtra: ['/home/u/notes'], denyExtra: ['/home/u/src/secret'] },
      ctx,
    );
    expect(config.allowRead).toContain('/home/u/notes');
    expect(config.denyRead).toContain('/home/u/src/secret');
    expect(config.denyWrite).toContain('/home/u/src/secret');
  });

  it('exports the per-worktree caches through the package managers variables', () => {
    expect(cacheEnv('/c')).toEqual({
      npm_config_cache: '/c/npm',
      PIP_CACHE_DIR: '/c/pip',
      GOMODCACHE: '/c/gomod',
      CARGO_HOME: '/c/cargo',
      GRADLE_USER_HOME: '/c/gradle',
      YARN_CACHE_FOLDER: '/c/yarn',
      PNPM_STORE_DIR: '/c/pnpm',
      MAVEN_OPTS: '-Dmaven.repo.local=/c/m2',
    });
  });
});
