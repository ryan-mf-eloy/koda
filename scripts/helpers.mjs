/* global process, console -- a Node script; the lint config gives Node globals to TypeScript files only */
// Builds the C programs that Koda puts on a host (L29 §5.2) and records their size and SHA-256.
// usage: node scripts/helpers.mjs [linux-x64|win32-x64|darwin-arm64|darwin-x64 …] [--sanitize] [--test]
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const args = process.argv.slice(2);
const sanitize = args.includes('--sanitize');
const here = `${process.platform}-${process.arch}`;

const STRICT = '-std=c11 -Wall -Wextra -Werror -pedantic -Wconversion -Wshadow -Wvla'.split(' ');
// No path and no date reaches the file, so one commit gives one hash.
const SAME = [`-ffile-prefix-map=${root}=.`];
const SAME_GNU = ['-Wl,--build-id=none', '-s'];
const HARD = ['-Os', '-fstack-protector-strong'];
const SANE = ['-O1', '-g', '-fno-omit-frame-pointer', '-fsanitize=address,undefined'];

/** The compiler of Apple, on a Mac. The linker leaves the names of the source files out. */
const darwin = (arch) => ({
  compiler: () => 'clang',
  system: undefined,
  flags: ['-arch', arch, '-mmacosx-version-min=12.0', '-Wl,-S,-x'],
  libraries: [],
  suffix: '',
  programs: { 'koda-disclaim': ['disclaim'] },
});

/** One static program serves glibc and musl hosts, so the C library is musl. */
const TARGETS = {
  'linux-x64': {
    compiler: () => (sanitize ? 'gcc' : 'musl-gcc'),
    system: 'posix',
    flags: [
      '-D_GNU_SOURCE',
      '-static-pie',
      '-fPIE',
      '-Wl,-z,relro,-z,now,-z,noexecstack',
      ...SAME_GNU,
    ],
    libraries: [],
    suffix: '',
    programs: {
      'koda-hook': ['hook', 'supervise'],
      'koda-netbridge': ['netbridge'],
      'koda-desk': ['desk'],
    },
  },
  'win32-x64': {
    compiler: () => (process.platform === 'win32' ? 'gcc' : 'x86_64-w64-mingw32-gcc'),
    system: 'win32',
    flags: [
      ...[
        '-D_WIN32_WINNT=0x0A00',
        '-DNTDDI_VERSION=0x0A000006',
        '-DUNICODE',
        '-D_UNICODE',
        '-municode',
        '-static',
      ],
      // A linker of an older release leaves these off, and it writes the time into the file.
      '-Wl,--dynamicbase,--high-entropy-va,--nxcompat,--no-insert-timestamp',
      ...SAME_GNU,
    ],
    libraries: ['-lws2_32', '-lbcrypt'],
    // What only one program needs.
    more: { 'koda-winsup': ['-lole32', '-loleaut32', '-lwbemuuid', '-liphlpapi', '-ladvapi32'] },
    suffix: '.exe',
    programs: { 'koda-hook': ['hook'], 'koda-git-credential': ['git'], 'koda-winsup': ['winsup'] },
  },
  'darwin-arm64': darwin('arm64'),
  'darwin-x64': darwin('x86_64'),
};

const sources = (dir) =>
  readdirSync(join(root, 'helpers', dir))
    .filter((name) => name.endsWith('.c'))
    .sort()
    .map((name) => join('helpers', dir, name));

function build(name) {
  const target = TARGETS[name];
  if (!target) throw new Error(`no such target: ${name}`);
  const out = join(root, 'out', sanitize ? 'helpers-sanitize' : 'helpers', name);
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  const manifest = {};
  for (const [program, dirs] of Object.entries(target.programs)) {
    const file = join(out, program + target.suffix);
    const code = [...(target.system ? ['common', target.system] : []), ...dirs].flatMap(sources);
    const own = sanitize ? ['-D_GNU_SOURCE', ...SANE] : [...HARD, ...target.flags, ...SAME];
    const libraries = [...target.libraries, ...(target.more?.[program] ?? [])];
    const line = [...STRICT, ...own, ...code, ...libraries, '-o', file];
    const done = spawnSync(target.compiler(), line, { cwd: root, stdio: 'inherit' });
    if (done.status !== 0) {
      console.error(`${target.compiler()} did not build ${program} for ${name}`);
      process.exit(1);
    }
    const bytes = readFileSync(file);
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    manifest[program] = { file: program + target.suffix, size: bytes.length, sha256 };
    console.warn(`${name} ${program} ${bytes.length} ${sha256}`);
  }
  writeFileSync(join(out, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
}

const named = args.filter((arg) => !arg.startsWith('--'));
for (const name of named.length ? named : [here]) build(name);
if (args.includes('--test')) {
  const vitest = join(root, 'node_modules/vitest/vitest.mjs');
  const env = { ...process.env, ...(sanitize ? { KODA_HELPERS_DIR: 'out/helpers-sanitize' } : {}) };
  const run = spawnSync(process.execPath, [vitest, 'run', '--project', 'helpers'], {
    cwd: root,
    stdio: 'inherit',
    env,
  });
  process.exitCode = run.status ?? 1;
}
