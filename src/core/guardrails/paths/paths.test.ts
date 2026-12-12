import { linkSync, mkdirSync, readFileSync, renameSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { tempDir } from '../../kernel/testing';
import {
  assertPosix,
  listChecked,
  readChecked,
  writeChecked,
  type CheckedFsOptions,
} from './checked-fs';
import { builtInDenylist } from './denylist';
import { checkScope, hostFlavour, realpathAll, resolvePath } from './resolve';
import type { ScopeRoots } from './scope';

const WINDOWS = process.platform === 'win32';
/**
 * `checked-fs` is the POSIX implementation of steps 4–6 (`O_NOFOLLOW`, `/` paths); Windows runs
 * them in the platform layer, and LocalWorkspace's contract tests cover AC 13 and step 4 there.
 */
const CHECKED_FS_UNSUPPORTED = WINDOWS;
/** Step 2 answers `/`-separated paths on Windows; `join` answers the host's separator. */
const slashes = (path: string) => path.replace(/\\/g, '/');

const errorCode = (fn: () => unknown): string | null => {
  try {
    fn();
    return null;
  } catch (error) {
    return (error as { code?: string }).code ?? 'unknown';
  }
};

describe('path checks (L09 §5.9)', () => {
  let dir: { path: string; cleanup(): void };
  let home: string;
  let out: string;
  let scope: ScopeRoots;
  let counter = 0;
  const fsOptions = (extra: Partial<CheckedFsOptions> = {}): CheckedFsOptions => ({
    scope,
    enforceScope: true,
    tempSuffix: () => `t${++counter}`,
    ...extra,
  });

  beforeEach(() => {
    dir = tempDir('koda-guardrails-');
    home = join(dir.path, 'home');
    out = join(home, 'Koda/agents/ada');
    mkdirSync(out, { recursive: true });
    mkdirSync(join(home, '.ssh'), { recursive: true });
    writeFileSync(join(home, '.ssh/id_ed25519'), 'secret');
    const data = join(home, '.config/Koda');
    mkdirSync(data, { recursive: true });
    scope = {
      read: [out],
      write: [out],
      denylist: realpathAll(builtInDenylist(home, WINDOWS ? 'win32' : 'linux', data)),
      cwd: out,
      caseInsensitive: process.platform !== 'linux',
    };
  });
  afterEach(() => dir.cleanup());

  const resolve = (text: string) => resolvePath(text, { cwd: out, flavour: hostFlavour() });

  it('L09 AC 11: a symlink in outputDir to ~/.ssh and the credential files are denied for read and write', () => {
    symlinkSync(join(home, '.ssh'), join(out, 'keys'));
    const viaLink = resolve('keys/id_ed25519');
    expect(viaLink).toBe(slashes(join(home, '.ssh/id_ed25519')));
    expect(errorCode(() => checkScope(viaLink, scope, 'read', false))).toBe(
      'guardrail.denylisted_path',
    );
    expect(errorCode(() => checkScope(viaLink, scope, 'write', false))).toBe(
      'guardrail.denylisted_path',
    );
    for (const rel of [
      '.vault-token',
      '.cargo/credentials.toml',
      '.zsh_history',
      '.config/git/credentials',
      '.config/Koda/koda.db',
    ]) {
      const abs = resolve(join(home, rel));
      for (const access of ['read', 'write'] as const) {
        expect(
          errorCode(() => checkScope(abs, scope, access, false)),
          `${rel} ${access}`,
        ).toBe('guardrail.denylisted_path');
      }
    }
    if (!CHECKED_FS_UNSUPPORTED) {
      expect(errorCode(() => readChecked(viaLink, fsOptions()))).toBe('guardrail.denylisted_path');
    }
  });

  it('steps 1-2 reject NUL, overlong paths and .. and resolve a missing tail under the deepest ancestor', () => {
    expect(errorCode(() => resolve('a\0b'))).toBe('guardrail.invalid_path');
    expect(errorCode(() => resolve('a'.repeat(4_097)))).toBe('guardrail.invalid_path');
    expect(errorCode(() => resolve('../../.ssh/id_ed25519'))).toBe('guardrail.invalid_path');
    expect(resolve('new/dir/file.txt')).toBe(slashes(join(out, 'new/dir/file.txt')));
    const win = (text: string) =>
      errorCode(() => resolvePath(text, { cwd: 'C:/x', flavour: 'win32', realpath: (p) => p }));
    expect(win('\\\\?\\C:\\x')).toBe('guardrail.invalid_path');
    expect(win('C:\\x\\CON')).toBe('guardrail.invalid_path');
    expect(win('C:\\x\\a.txt:stream')).toBe('guardrail.invalid_path');
    expect(win('\\\\server\\share\\a')).toBe('guardrail.invalid_path');
  });

  it('step 3 compares component-wise, never by string prefix', () => {
    expect(errorCode(() => checkScope(`${out}x/file`, scope, 'write', true))).toBe(
      'guardrail.outside_scope',
    );
    expect(errorCode(() => checkScope(`${out}/file`, scope, 'write', true))).toBeNull();
  });

  // POSIX-only like AC 13: on Windows `checked-fs` refuses by design (`assertPosix`, a wiring
  // error, `core.internal`). A Windows case for AC 12 belongs to the platform layer and is owed.
  it.skipIf(CHECKED_FS_UNSUPPORTED)(
    'L09 AC 12: replacing a parent directory with a symlink between check and open aborts with guardrail.scope_race',
    () => {
      const sub = join(out, 'sub');
      mkdirSync(sub);
      writeFileSync(join(sub, 'a.txt'), 'inside');
      const elsewhere = join(dir.path, 'elsewhere');
      mkdirSync(elsewhere);
      writeFileSync(join(elsewhere, 'a.txt'), 'outside');
      const target = resolve('sub/a.txt');
      const swap = () => {
        renameSync(sub, join(out, 'sub-old'));
        symlinkSync(elsewhere, sub);
      };
      expect(errorCode(() => readChecked(target, fsOptions({ beforeOpen: swap })))).toBe(
        'guardrail.scope_race',
      );
    },
  );

  it.skipIf(CHECKED_FS_UNSUPPORTED)(
    'L09 AC 13: writing a file with a second hard link outside scope leaves the outside link intact',
    () => {
      const outside = join(dir.path, 'outside.txt');
      writeFileSync(outside, 'original');
      const inside = join(out, 'linked.txt');
      linkSync(outside, inside);
      writeChecked(resolve('linked.txt'), 'replaced', fsOptions());
      expect(readFileSync(inside, 'utf8')).toBe('replaced');
      expect(readFileSync(outside, 'utf8')).toBe('original');
    },
  );

  it.skipIf(CHECKED_FS_UNSUPPORTED)(
    'step 4 refuses a symlink as the final component; step 6 lists without following',
    () => {
      writeFileSync(join(out, 'real.txt'), 'x');
      symlinkSync(join(out, 'real.txt'), join(out, 'alias.txt'));
      expect(errorCode(() => readChecked(join(out, 'alias.txt'), fsOptions()))).toBe(
        'guardrail.scope_race',
      );
      const kinds = Object.fromEntries(listChecked(out, fsOptions()).map((e) => [e.name, e.kind]));
      expect(kinds).toEqual({ 'real.txt': 'file', 'alias.txt': 'symlink' });
      writeChecked(join(out, 'deep/er/new.txt'), 'n', fsOptions());
      expect(readChecked(join(out, 'deep/er/new.txt'), fsOptions()).toString()).toBe('n');
    },
  );

  it('checked-fs refuses to run on Windows (POSIX-only, exported)', () => {
    expect(() => assertPosix('win32')).toThrow(expect.objectContaining({ code: 'core.internal' }));
    expect(() => assertPosix('linux')).not.toThrow();
    expect(() => assertPosix('darwin')).not.toThrow();
  });
});
