import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { migratedTestDb, type MigratedTestDb } from '../db/testing';
import { realClock } from '../kernel';
import { createProcesses } from './index';
import { createProcInfo } from './proc-info';
import { fakeEnvPolicy } from './testing';

const linux = process.platform === 'linux';
const ENV = { PATH: process.env['PATH'] ?? '/usr/bin:/bin' };

let t: MigratedTestDb;

function build(bootId: string) {
  return createProcesses({
    db: t.db,
    clock: realClock,
    ids: t.ids,
    logger: t.logger,
    bootId,
    envPolicy: fakeEnvPolicy(),
  });
}

function spawnSleeper(bootId: string) {
  return build(bootId).spawner.spawn({
    owner: 'tool',
    runId: null,
    stepId: null,
    command: '/bin/sh',
    args: ['-c', 'sleep 30'],
    cwd: t.dir,
    env: ENV,
    sandboxed: false,
  });
}

function ended(id: string): { ended_at: number | null; exit_code: number | null } {
  return t.db.conn.prepare('SELECT ended_at, exit_code FROM processes WHERE id = ?').get(id) as {
    ended_at: number | null;
    exit_code: number | null;
  };
}

beforeEach(() => {
  t = migratedTestDb();
});
afterEach(() => t.close());

describe.skipIf(!linux)('ProcessRegistry reaping (L06 §6.1 step 1)', () => {
  it('L06 AC 19: an orphan of another boot whose start time matches is killed and closed', async () => {
    const orphan = await spawnSleeper('boot-old');
    const registry = build('boot-new').registry;
    expect(registry.liveFromOtherBoots('boot-new').map((r) => r.id)).toEqual([orphan.processId]);
    expect(registry.liveFromOtherBoots('boot-old')).toEqual([]);

    const result = await registry.reapOrphans('boot-new', 1_000);
    expect(result).toEqual({ reaped: [orphan.processId], skipped: [] });
    await orphan.exited;
    expect(createProcInfo().groupAlive(orphan.pid)).toBe(false);
    expect(ended(orphan.processId).ended_at).not.toBeNull();
    expect(ended(orphan.processId).exit_code).toBeNull();
  });

  it('L06 AC 19: a live pid whose start time differs is not signalled; its row is closed', async () => {
    const stranger = await spawnSleeper('boot-old');
    t.db.conn
      .prepare('UPDATE processes SET proc_start_time = proc_start_time + 1 WHERE id = ?')
      .run(stranger.processId);
    const result = await build('boot-new').registry.reapOrphans('boot-new', 1_000);
    expect(result).toEqual({ reaped: [], skipped: [stranger.processId] });
    expect(createProcInfo().pidAlive(stranger.pid)).toBe(true);
    expect(ended(stranger.processId).ended_at).not.toBeNull();
    stranger.kill('SIGKILL');
    await stranger.exited;
  });

  it('a row whose pid is gone is closed without a signal', async () => {
    const gone = await spawnSleeper('boot-old');
    // The row stays open while the process is killed behind the registry's back.
    t.db.conn.prepare('UPDATE processes SET ended_at = NULL WHERE id = ?').run(gone.processId);
    process.kill(-gone.pid, 'SIGKILL');
    await gone.exited;
    t.db.conn
      .prepare('UPDATE processes SET ended_at = NULL, exit_code = NULL WHERE id = ?')
      .run(gone.processId);
    const result = await build('boot-new').registry.reapOrphans('boot-new', 1_000);
    expect(result).toEqual({ reaped: [], skipped: [gone.processId] });
    expect(ended(gone.processId).ended_at).not.toBeNull();
  });

  it('markEnded closes a row once', async () => {
    const child = await spawnSleeper('boot-old');
    const registry = build('boot-new').registry;
    registry.markEnded(child.processId, 7);
    child.kill('SIGKILL');
    await child.exited;
    expect(ended(child.processId).exit_code).toBe(7);
  });
});
