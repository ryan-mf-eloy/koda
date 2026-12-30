import { spawnSync } from 'node:child_process';
import {
  existsSync,
  linkSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  renameSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { tempDir } from '../../kernel/testing';
import type { HostFence } from '../ports';
import { launchBoxed } from './launch';

const { platform } = process;
const bwrap = ['--unshare-all', '--ro-bind', '/', '/', '--proc', '/proc', '--dev', '/dev', 'true'];
const able =
  platform === 'darwin' || (platform === 'linux' && spawnSync('bwrap', bwrap).status === 0);

/** Each test runs two commands: what the first one did must not open anything to the second. */
describe.skipIf(!able)('a denied path below a folder that can be written (L09 §5.9)', () => {
  let dir: ReturnType<typeof tempDir>;
  let home: string;
  let work: string;
  let fence: HostFence;
  let count = 0;
  /** The programs of a small system instead of those of this one. */
  let tools = '';
  beforeEach(() => {
    tools = '';
    dir = tempDir('koda-denied-');
    home = realpathSync(dir.path);
    work = join(home, 'work');
    for (const path of [work, join(home, '.koda/run'), join(home, '.koda/runtime')])
      mkdirSync(path, { recursive: true });
    fence = {
      read: [
        ...['/usr', '/bin', '/sbin', '/lib', '/lib64', '/etc', '/opt/homebrew'],
        ...['/System', '/Library', '/private/var/select'],
      ],
      write: [work],
      denied: [join(home, '.koda')],
      kept: [join(home, '.koda/runtime')],
    };
  });
  afterEach(() => dir.cleanup());

  const file = (path: string, text = 'TOKEN') => {
    mkdirSync(dirname(join(home, path)), { recursive: true });
    writeFileSync(join(home, path), text);
  };
  const deny = (...paths: string[]) => {
    fence = { ...fence, denied: [join(home, '.koda'), ...paths.map((path) => join(home, path))] };
  };
  const run = (script: string) => {
    const box = join(home, `.koda/run/prc_${(count += 1)}.box`);
    const [program = '', ...args] = launchBoxed({
      ...{ os: platform === 'darwin' ? 'darwin' : 'linux', argv: ['/bin/sh', '-c', script] },
      ...{ cwd: work, fence, box, way: 'none' },
    }).map((part) => part.replace('PATH=/usr/bin:', `PATH=${tools}/usr/bin:`));
    const env = { PATH: process.env['PATH'], HOME: home };
    const done = spawnSync(program, args, { env, encoding: 'utf8', timeout: 20_000 });
    return done.status === 125 ? 'refused' : done.stdout;
  };

  it('R5345: a denied folder stays closed after a command tried to move its parent', () => {
    file('work/conf/deep/secrets/key');
    deny('work/conf/deep/secrets');
    expect(run('cat conf/deep/secrets/key || echo closed')).toBe('closed\n');
    expect(run('mv conf moved || mv conf/deep moved || echo held')).toBe('held\n');
    expect(run('mv /proc/self/fd/3/conf moved 3< . || echo held')).toBe('held\n');
    expect(run('cat moved/deep/secrets/key moved/secrets/key || echo closed')).toBe('closed\n');
    expect(run('echo x > conf/beside && cat conf/beside')).toBe('x\n');
  });

  it('R5345: a denied file stays closed after a command tried to move its parent', () => {
    file('work/conf/key');
    deny('work/conf/key');
    expect(run('mv conf moved || echo held')).toBe('held\n');
    expect(run('cat moved/key || echo closed')).not.toContain('TOKEN');
  });

  it.for(['this system', 'BusyBox'])(
    'R5345: a denied file is closed under its other names, and only that one (%s)',
    (of, ctx) => {
      if (of === 'BusyBox') {
        if (!existsSync('/usr/bin/busybox')) return ctx.skip();
        mkdirSync(join(home, 'small'));
        for (const name of ['find', 'ls', 'awk', 'sed', 'sort', 'readlink', 'head'])
          symlinkSync('/usr/bin/busybox', join(home, 'small', name));
        tools = `${join(home, 'small')}:`;
      }
      file('work/conf/key');
      file('work/conf/secrets/key');
      file('keys [1]*/deep/key');
      file('work/plain', 'mine\n');
      file('.koda/runtime/node', 'node\n');
      const names = [
        ['work/conf/key', 'work/one'],
        ['work/conf/secrets/key', 'work/sub/ two  names'],
        ['keys [1]*/deep/key', 'work/sub/outside'],
        ['work/plain', 'work/sub/plain'],
        ['.koda/runtime/node', 'work/sub/node'],
      ];
      mkdirSync(join(work, 'sub'));
      for (const [from = '', to = ''] of names) linkSync(join(home, from), join(home, to));
      deny('work/conf/key', 'work/conf/secrets', 'keys [1]*');
      expect(run('cat one sub/\\ two* sub/outside; cat sub/plain sub/node')).toBe('mine\nnode\n');
      run('echo x > one; echo x > sub/outside; mv sub moved');
      expect(readFileSync(join(home, 'keys [1]*/deep/key'), 'utf8')).toBe('TOKEN');
      expect(run('cat one */outside */\\ two*')).toBe('');
    },
  );

  it('R5345: a second name that takes two lines stops the start', () => {
    file('work/conf/key');
    linkSync(join(work, 'conf/key'), join(work, 'a\nb'));
    expect(run('echo ran')).toBe('ran\n');
    deny('work/conf/key');
    expect(run('echo ran')).toBe('refused');
  });

  it('R5345: a denied file whose own name takes two lines is closed under its other name', () => {
    file('keys/a\nb');
    linkSync(join(home, 'keys/a\nb'), join(work, 'alias'));
    deny('keys');
    expect(run('cat alias || echo closed')).not.toContain('TOKEN');
  });

  it('R5345: the folder of a denied path that is not there yet cannot be moved', () => {
    mkdirSync(join(work, 'conf'));
    deny('work/conf/later/secrets');
    expect(run('mv conf moved || echo held; echo x > conf/a; cat conf/a')).toBe('held\nx\n');
    // Another program makes it between two commands.
    file('work/conf/later/secrets/key');
    expect(run('mv conf/later moved || echo held')).toBe('held\n');
    expect(run('cat moved/secrets/key conf/later/secrets/key || echo closed')).toBe('closed\n');
  });

  it('R5345: a denied path stays closed when another program moves its folder meanwhile', () => {
    file('work/conf/secrets/key');
    deny('work/conf/secrets');
    const box = `${home}/.koda/run/prc_${count + 1}.box`;
    const [program = '', ...args] = launchBoxed({
      ...{ os: platform === 'darwin' ? 'darwin' : 'linux', cwd: work, fence, box, way: 'none' },
      argv: [
        '/bin/sh',
        '-c',
        'touch began; while [ ! -d moved ]; do sleep 0.1; done; cat moved/secrets/key || echo closed',
      ],
    });
    count += 1;
    const script = `"$@" & while [ ! -e "$W/began" ]; do sleep 0.1; done; mv "$W/conf" "$W/moved"; wait`;
    const { stdout } = spawnSync('/bin/sh', ['-c', script, 'host', program, ...args], {
      env: { PATH: process.env['PATH'], HOME: home, W: work },
      encoding: 'utf8',
      timeout: 20_000,
    });
    if (platform === 'linux') expect(stdout).toBe('closed\n');
    renameSync(join(work, 'moved'), join(work, 'conf'));
    expect(run('cat conf/secrets/key || echo closed')).toBe('closed\n');
  });

  it('R5346: a link on the way to a denied path leads where it led', () => {
    file('work/real/secrets/key');
    mkdirSync(join(work, 'up'));
    symlinkSync('../real', join(work, 'up/conf'));
    // The host tells where the entry leads, as long as the link is there.
    deny('work/up/conf/secrets', 'work/real/secrets');
    expect(run('mv real moved || mv up moved || echo held')).toBe('held\n');
    run('rm up/conf; mkdir up/conf; echo mine > up/conf/file');
    expect(readlinkSync(join(work, 'up/conf'))).toBe('../real');
    // What the command made is kept beside it.
    const aside = readdirSync(join(work, 'up')).filter((name) => name.startsWith('.koda-'));
    if (platform === 'linux') expect(aside).toHaveLength(1);
    expect(run('cat real/secrets/key || echo closed')).toBe('closed\n');
  });
});
