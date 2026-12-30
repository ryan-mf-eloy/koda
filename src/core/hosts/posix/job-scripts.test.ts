import { spawn } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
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
