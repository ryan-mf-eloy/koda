import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { buffer } from 'node:stream/consumers';
import { beforeEach, describe, expect, it, onTestFinished } from 'vitest';
import { tempDir } from '../../kernel/testing';
import { followJob, runPlain, startJob, WRAPPER } from './job-scripts';
import { startPipes } from './live-scripts';

/** What the programs of one system do otherwise, in the place of its own ones. */

const NODE = `#!${process.execPath}\n`;
/** uutils 0.8, the coreutils of Ubuntu 26.04: \`dd\` cuts a file to the place where it stopped. */
const UUTILS_DD = `${NODE}const fs = require('node:fs');
const block = Buffer.alloc(65536);
const read = fs.readSync(0, block);
if (read > 0) fs.writeSync(1, block, 0, read);
else if (!process.argv.includes('conv=notrunc')) fs.ftruncateSync(1, 0);
`;
/** uutils 0.10: `dd` collects what it reads until a block is full, and `head` writes each piece. */
const COLLECTING_DD = `#!/bin/sh
[ "$1" != --version ] || { echo 'dd (uutils coreutils) 0.10.0'; exit; }
[ ! -t 0 ] && all=$(cat; echo .) && printf %s "\${all%.}"
`;
const HEAD = `${NODE}const fs = require('node:fs');
const block = Buffer.alloc(65536);
for (let left = Number(process.argv[3]), read; left > 0; left -= read) {
  read = fs.readSync(0, block, 0, Math.min(left, block.length));
  if (read === 0) break;
  fs.writeSync(1, block, 0, read);
}
`;
const place = { os: 'darwin', path: null, run: '/tmp/run' };
let folder: string;
let bin: string;
beforeEach(() => {
  const made = tempDir('koda-jobs-');
  onTestFinished(() => made.cleanup());
  folder = made.path;
  bin = join(folder, 'bin');
  mkdirSync(bin);
});
const program = (name: string, text: string) =>
  writeFileSync(join(bin, name), text, { mode: 0o755 });

/** Runs the shell with those programs first, as the leader of a group. */
async function shell(args: readonly string[], input = '') {
  const child = spawn('/bin/sh', args, {
    detached: true,
    env: { PATH: `${bin}:/usr/bin:/bin` },
  });
  onTestFinished(() => void child.kill('SIGKILL'));
  // Its input stays open: the end of it is the end of the channel.
  child.stdin.write(input);
  const code = new Promise<number | null>((resolve) => child.once('exit', resolve));
  const [stdout, stderr] = await Promise.all([buffer(child.stdout), buffer(child.stderr)]);
  return { stdout: stdout.toString(), stderr: stderr.toString(), code: await code };
}

describe.skipIf(process.platform === 'win32')('the scripts of a job', () => {
  it('keeps the output of a command after its end, whatever `dd` does with a file', async () => {
    program('dd', UUTILS_DD);
    const command = ['/bin/sh', '-c', 'echo one; echo two >&2; exit 3'];
    const base = join(folder, 'job');
    const { code } = await shell(['-c', WRAPPER, 'koda', base, '022', '/usr/bin:/bin', ...command]);
    expect(code).toBe(3);
    expect(readFileSync(`${base}.out`, 'utf8')).toBe('one\n');
    expect(readFileSync(`${base}.err`, 'utf8')).toBe('two\n');
  });

  it('R5413: keeps what a command says while it goes on, also with a `dd` that collects it', async () => {
    program('dd', COLLECTING_DD);
    program('head', HEAD);
    const base = join(folder, 'job');
    const waits = 'echo one; while [ ! -f "$0" ]; do sleep 0.02; done; echo two';
    const command = ['/bin/sh', '-c', waits, join(folder, 'go')];
    const job = shell(['-c', WRAPPER, 'koda', base, '022', '/usr/bin:/bin', ...command]);
    const said = () => (existsSync(`${base}.out`) ? readFileSync(`${base}.out`, 'utf8') : '');
    await expect.poll(said, { timeout: 10_000 }).toBe('one\n');
    writeFileSync(join(folder, 'go'), '');
    expect((await job).code).toBe(0);
    expect(said()).toBe('one\ntwo\n');
  });

  // A pipe of macOS holds 8 KiB, so no read gives more. Linux can make one as small.
  it.runIf(process.platform === 'linux')(
    'R5439: keeps a long output that comes in small pieces without a program for each one',
    { timeout: 60_000 },
    async () => {
      const looks = join(folder, 'looks');
      program('wc', `#!/bin/sh\necho >> '${looks}'\nexec /usr/bin/wc "$@"\n`);
      const small = 'python3 -c "import fcntl; fcntl.fcntl(1, fcntl.F_SETPIPE_SZ, 4096)"';
      const command = ['/bin/sh', '-c', `${small} && head -c 9000000 /dev/zero`];
      const base = join(folder, 'job');
      const args = ['-c', WRAPPER, 'koda', base, '022', '/usr/bin:/bin', ...command];
      expect((await shell(args)).code).toBe(0);
      const kept = readFileSync(`${base}.out`).length;
      expect(kept).toBeGreaterThanOrEqual(8 * 1024 * 1024);
      expect(kept).toBeLessThan(8 * 1024 * 1024 + 65_536);
      expect(readFileSync(looks, 'utf8').length).toBeLessThan(200);
    },
  );

  it('gives both outputs from an offset, and how the command ended', async () => {
    const files = { pid: '1 1\n', out: 'one\ntwo\n', err: 'three\n', status: '3\n' };
    for (const [name, text] of Object.entries(files))
      writeFileSync(join(folder, `prc_1.${name}`), text);
    const script = followJob({ ...place, run: folder }, 'prc_1', { out: 4, err: 0 }, 'koda-mark');
    const { stdout, stderr } = await shell(['-s'], script);
    expect(stdout).toBe('koda-mark\ntwo\n');
    expect(stderr).toBe('koda-mark 1 1\nthree\nkoda-mark end 3 \n');
  });
});

it('R5242: no script shares the input of its shell with a second one', () => {
  const command = { argv: ['true'], cwd: '/', env: {} };
  const use = { mark: 'koda-mark', folder: '/tmp/k', under: ['/bin/sh'] };
  const scripts = [
    followJob(place, 'prc_1', { out: 0, err: 0 }, 'koda-mark'),
    runPlain(command, place, 'koda-mark', 3),
    startJob(command, place, 'prc_1', 'koda-mark'),
    startPipes(command, place, use),
  ];
  for (const script of scripts) expect(script).not.toMatch(/\d<&0/);
});

it('R5247: no script writes `--` after the mode of `chmod`, which macOS takes for a file', () => {
  const core = join(import.meta.dirname, '../..');
  const files = readdirSync(core, { recursive: true, encoding: 'utf8' }).filter(
    (name) => name.endsWith('.ts') && !/\.(?:test|ssh)\.ts$/.test(name),
  );
  expect(files.length).toBeGreaterThan(1_000);
  const odd = files.filter((name) =>
    /\bchmod (?:-\w+ )*[\w=,+]+ -- /.test(readFileSync(join(core, name), 'utf8')),
  );
  expect(odd).toEqual([]);
});
