import {
  existsSync,
  linkSync,
  mkdirSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { migratedTestDb, type MigratedTestDb } from '../db/testing';
import { realClock } from '../kernel';
import { sandboxOrSkip } from '../kernel/testing';
import { createLogger, memorySink } from '../kernel/logger';
import { createProbeRunner, createProcesses, type ProcessesModule } from '../processes';
import { createSandbox, createSrtBackend, type LocalSandbox } from './index';

/** Denied paths inside a folder that a command may write (L09 §5.9), with the real sandbox. */

const { platform } = process;
const supported = platform === 'linux' || platform === 'darwin';

describe.skipIf(!supported)('a denied path below a folder that can be written (R5345)', () => {
  let t: MigratedTestDb;
  let sandbox: LocalSandbox;
  let processes: ProcessesModule;
  let active = false;
  let work = '';
  let denylist: string[] = [];
  let count = 0;

  beforeAll(async () => {
    t = migratedTestDb();
    const root = realpathSync(t.dir);
    sandbox = createSandbox({
      platform,
      probe: createProbeRunner(process.env),
      backend: createSrtBackend(),
      logger: createLogger({ clock: realClock, sinks: [memorySink()], level: 'debug' }),
      context: () => ({ home: join(root, 'home'), dataDirs: [join(root, 'data')], denylist }),
      listDir: () => [],
      osRelease: () => null,
      ripgrep: () => import('@vscode/ripgrep').then((m) => m.rgPath),
    });
    active = (await sandbox.probe()) === 'active';
    processes = createProcesses({
      ...{ db: t.db, clock: realClock, ids: t.ids, logger: t.logger, bootId: 'boot-a' },
      envPolicy: { isAllowedName: () => true },
    });
    processes.setConfiner(sandbox);
  }, 60_000);
  afterAll(async () => {
    if (active) await createSrtBackend().reset();
    t.close();
  });
  beforeEach((ctx) => {
    sandboxOrSkip(active, ctx);
    work = join(realpathSync(t.dir), 'home', `work${(count += 1)}`);
    mkdirSync(work, { recursive: true });
    denylist = [];
  });

  const file = (path: string, text = 'TOKEN') => {
    mkdirSync(dirname(join(work, path)), { recursive: true });
    writeFileSync(join(work, path), text);
  };
  /** What the Core does before each command: the entry, and where its links lead now. */
  const deny = (...paths: string[]) => {
    const real = (path: string): string =>
      existsSync(path)
        ? realpathSync(path)
        : join(real(dirname(path)), path.split('/').at(-1) ?? '');
    denylist = paths.flatMap((path) => [join(work, path), real(join(work, path))]);
  };
  async function run(script: string) {
    const child = await processes.spawner.spawn({
      ...{ owner: 'tool', runId: null, stepId: null, command: '/bin/sh', args: ['-c', script] },
      ...{ cwd: work, env: { PATH: process.env['PATH'] ?? '/usr/bin:/bin' }, sandboxed: true },
      profile: { readRoots: [], writeRoots: [work], proxyPort: 9, proxyUrl: null },
    });
    let out = '';
    child.stdout?.on('data', (chunk: Buffer) => (out += chunk.toString()));
    await child.exited;
    return out;
  }

  it('R5345: a denied folder stays closed after a command tried to move its parent', async () => {
    file('conf/deep/secrets/key');
    deny('conf/deep/secrets');
    expect(await run('cat conf/deep/secrets/key || echo closed')).toBe('closed\n');
    expect(await run('mv conf moved || mv conf/deep moved || echo held')).toBe('held\n');
    expect(await run('cat moved/deep/secrets/key moved/secrets/key || echo closed')).toBe(
      'closed\n',
    );
    expect(await run('echo x > conf/beside && cat conf/beside')).toBe('x\n');
  });

  it('R5345: a denied file stays closed after a command tried to move its parent', async () => {
    file('conf/key');
    deny('conf/key');
    expect(await run('mv conf moved || echo held')).toBe('held\n');
    expect(await run('cat moved/key || echo closed')).toBe('closed\n');
  });

  it('R5345: a denied file is closed under its other names, and only the denied one', async () => {
    file('conf/key');
    file('conf/secrets/key');
    file('plain', 'mine');
    linkSync(join(work, 'conf/key'), join(work, 'one'));
    mkdirSync(join(work, 'sub'));
    linkSync(join(work, 'conf/secrets/key'), join(work, 'sub/two'));
    linkSync(join(work, 'plain'), join(work, 'sub/three'));
    deny('conf/key', 'conf/secrets');
    expect(await run('cat one || echo closed; cat sub/two || echo closed; cat sub/three')).toBe(
      'closed\nclosed\nmine',
    );
    await run('echo x > one; echo x > sub/two; mv sub moved');
    expect(readFileSync(join(work, 'conf/key'), 'utf8')).toBe('TOKEN');
    expect(await run('cat moved/two sub/two || echo closed')).toBe('closed\n');
  });

  it('R5345: a denied file outside is closed under its name inside', async () => {
    const outside = join(dirname(work), `keys${count}`);
    mkdirSync(join(outside, 'deep'), { recursive: true });
    writeFileSync(join(outside, 'deep/key'), 'TOKEN');
    linkSync(join(outside, 'deep/key'), join(work, 'alias'));
    denylist = [outside];
    expect(await run('cat alias || echo closed')).toBe('closed\n');
  });

  it('R5345: the folder of a denied path that is not there yet cannot be moved', async () => {
    mkdirSync(join(work, 'conf'));
    deny('conf/later/secrets');
    expect(await run('mv conf moved || echo held; echo x > conf/a; cat conf/a')).toBe('held\nx\n');
    // Another program makes it between two commands.
    file('conf/later/secrets/key');
    deny('conf/later/secrets');
    expect(await run('mv conf/later moved || echo held')).toBe('held\n');
    expect(await run('cat moved/secrets/key conf/later/secrets/key || echo closed')).toBe(
      'closed\n',
    );
  });

  it('R5345: a link on the way to a denied path leads where it led', async () => {
    file('real/secrets/key');
    symlinkSync('real', join(work, 'conf'));
    deny('conf/secrets');
    expect(await run('mv real moved || echo held')).toBe('held\n');
    await run('rm conf; mkdir conf; echo x > conf/mine');
    deny('conf/secrets');
    expect(readlinkSync(join(work, 'conf'))).toBe('real');
    expect(await run('cat real/secrets/key || echo closed')).toBe('closed\n');
  });
});
