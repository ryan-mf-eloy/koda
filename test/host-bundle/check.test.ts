import { describe, expect, it } from 'vitest';
import type { Listed } from '../../scripts/host-bundle/archive';
import { problems, tooNew } from '../../scripts/host-bundle/check';
import { foreign, isProgram, wanted, type Target } from '../../scripts/host-bundle/files';

const MACHINE = '/home/builder/koda';
const file = (path: string, data = ''): Listed => ({
  path,
  data: Buffer.from(data, 'latin1'),
  executable: false,
  kind: 'file',
});
const GOOD: Record<Target, Listed[]> = {
  'linux-x64': [
    file('LICENSE'),
    file('bin/node'),
    file('bin/koda-core'),
    file('app/package.json'),
    file('app/core-cli.js'),
    file('app/chunks/kernel-B2x.js'),
    file('app/resources/skills/koda/SKILL.md'),
    file('app/node_modules/better-sqlite3/build/Release/better_sqlite3.node'),
    file('app/node_modules/node-pty/build/Release/pty.node'),
    file('app/node_modules/sqlite-vec-linux-x64/vec0.so'),
    file('app/node_modules/@scope/one/node_modules/two/LICENSE.md'),
  ],
  'win32-x64': [
    file('LICENSE'),
    file('bin/node.exe'),
    file('app/core-cli.js'),
    file('app/node_modules/better-sqlite3/prebuilds/win32-x64.node'),
    file('app/node_modules/node-pty/prebuilds/win32-x64/conpty.node'),
    file('app/node_modules/sqlite-vec-windows-x64/vec0.dll'),
  ],
};
const elf = (...versions: string[]) => '\x7fELF\0' + versions.join('\0') + '\0';

describe('what a host gets of a package (L29 §5.6)', () => {
  it.each([
    ['dist/index.js', 'zod', true],
    ['LICENSE', 'zod', true],
    ['dist/index.d.ts', 'zod', false],
    ['dist/index.js.map', 'zod', false],
    ['src/index.ts', 'zod', false],
    ['test/index.js', 'zod', false],
    ['README.md', 'zod', false],
    ['deps/sqlite3/sqlite3.c', 'better-sqlite3', false],
    ['prebuilds/linux-x64/pty.node', 'node-pty', true],
    ['prebuilds/darwin-arm64/pty.node', 'node-pty', false],
    ['prebuilds/win32-x64/conpty.node', 'node-pty', false],
    ['vec0.so', 'sqlite-vec-linux-x64', true],
    ['bin/rg', 'ripgrep-linux-x64', true],
    ['bin/rg', 'ripgrep-darwin-arm64', false],
  ])('%s of %s: %s', (path, name, expected) => {
    expect(wanted(path, name, 'linux-x64')).toBe(expected);
  });

  it('knows a package for another system and a program without an ending', () => {
    expect(foreign('sqlite-vec-windows-x64', 'linux-x64')).toBe(true);
    expect(foreign('sqlite-vec-windows-x64', 'win32-x64')).toBe(false);
    expect(foreign('sqlite-vec', 'linux-x64')).toBe(false);
    expect(isProgram('bin/rg')).toBe(true);
    expect(isProgram('bin/cli.js')).toBe(false);
  });
});

describe('the check of a finished bundle (L29 §5.6)', () => {
  it.each(['linux-x64', 'win32-x64'] as const)('accepts a whole bundle for %s', (target) => {
    expect(problems(GOOD[target], target, MACHINE)).toEqual([]);
    expect(problems(GOOD[target].slice(0, -2), target, MACHINE)[0]).toMatch(/^missing: /);
  });

  it.each<[string, Listed]>([
    ['leads out of the folder: ../.ssh/config', file('../.ssh/config')],
    ['leads out of the folder: /etc/passwd', file('/etc/passwd')],
    ['leads out of the folder: app/./x.js', file('app/./x.js')],
    ['not a plain file: app/chunks/a.js', { ...file('app/chunks/a.js'), kind: 'other' }],
    ['a path is there twice', file('bin/node')],
    ['does not belong here: app/core-cli.js.map', file('app/core-cli.js.map')],
    ['does not belong here: app/.env', file('app/.env')],
    ['does not belong here: app/node_modules/a/.env', file('app/node_modules/a/.env')],
    ['does not belong here: app/node_modules/a/a.ts', file('app/node_modules/a/a.ts')],
    [
      'has hooks of the test build: app/chunks/a.js',
      file('app/chunks/a.js', 'function contractWithTestHooks() {}'),
    ],
    [
      'has hooks of the test build: app/core-cli.js',
      file('app/core-cli.js', 'function steeredClock(base) {}'),
    ],
    [
      'names a folder of the build machine: app/chunks/a.js',
      file('app/chunks/a.js', MACHINE + '/src'),
    ],
    [
      'asks for GLIBC_2.34: app/node_modules/a/build/Release/a.node',
      file('app/node_modules/a/build/Release/a.node', elf('GLIBC_2.2.5', 'GLIBC_2.34')),
    ],
  ])('names what must not be there: %s', (problem, entry) => {
    expect(problems([...GOOD['linux-x64'], entry], 'linux-x64', MACHINE)).toContain(problem);
  });

  it('reads the versions that a library asks for, with the limits of Debian 11', () => {
    const asked = elf('GLIBC_2.31', 'GLIBC_2.31.1', 'GLIBC_3.0', 'GLIBCXX_3.4.28', 'CXXABI_1.3.13');
    expect(tooNew(Buffer.from(asked, 'latin1'))).toEqual([
      'CXXABI_1.3.13',
      'GLIBC_2.31.1',
      'GLIBC_3.0',
    ]);
    expect(tooNew(Buffer.from('text\0GLIBC_9.9\0'))).toEqual([]);
  });
});
