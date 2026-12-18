import { expect, it, vi } from 'vitest';
import { migratedTestDb, seedToolRun } from '../db/testing';
import { KodaError } from '../kernel';
import { setup } from './fixture';

const fixture = setup(migratedTestDb, seedToolRun);

it.each([
  ['net.unreachable', 1],
  ['net.timeout', 0],
  ['forge.unavailable', 0],
  ['rpc.rate_limited', 0],
] as const)(
  'L20 AC 30: record %s without deriving connectivity from the retry delay',
  async (code, network) => {
    const f = fixture(() => {
      if (code === 'forge.unavailable') return new Response(null, { status: 503 });
      if (code === 'rpc.rate_limited')
        return new Response(null, { status: 429, headers: { 'retry-after': '5' } });
      throw new KodaError(code);
    });
    await expect(f.events.poll(f.repoId, 'issues')).rejects.toMatchObject({ code });
    const record = f.db.conn
      .prepare('select state,last_error,network_error,next_due_at from sync_jobs where id=?')
      .get('forge:' + f.repoId);
    expect(record).toEqual({
      state: 'failing',
      last_error: code,
      network_error: network,
      next_due_at: expect.any(Number),
    });
    expect(
      f.db.conn
        .prepare('select backoff_ms,last_error from forge_sync where repo_id=? and resource=?')
        .get(f.repoId, 'issues'),
    ).toEqual({
      last_error: code,
      backoff_ms: code === 'rpc.rate_limited' ? 0 : 30000,
    });
  },
);

it('L20 AC 30: a cached issue fallback does not mark later resources stale', async () => {
  let unavailable = false;
  const f = fixture((_request, path) => {
    if (path.endsWith('/issues') && unavailable) return new Response(null, { status: 503 });
    if (path.endsWith('/actions/runs')) return Response.json({ workflow_runs: [] });
    return Response.json([]);
  });
  await f.events.poll(f.repoId, 'issues');
  unavailable = true;
  await f.events.poll(f.repoId);
  const rows = f.db.conn
    .prepare(
      'select resource,last_status,last_error,backoff_ms from forge_sync where repo_id=? order by resource',
    )
    .all(f.repoId);
  expect(rows).toEqual([
    { resource: 'checks', last_status: null, last_error: null, backoff_ms: 0 },
    { resource: 'issues', last_status: 503, last_error: 'forge.unavailable', backoff_ms: 30000 },
    { resource: 'pipelines', last_status: 200, last_error: null, backoff_ms: 0 },
    { resource: 'pulls', last_status: 200, last_error: null, backoff_ms: 0 },
  ]);
});

it('L20 AC 30: distinguish a timed-out connection from the consumer deadline', async () => {
  const f = fixture(() => {
    throw new KodaError('net.timeout', { detail: 'connect' });
  });
  await expect(f.events.poll(f.repoId, 'issues')).rejects.toMatchObject({ code: 'net.timeout' });
  expect(
    f.db.conn
      .prepare('select last_error,network_error from sync_jobs where id=?')
      .get('forge:' + f.repoId),
  ).toEqual({ last_error: 'net.timeout', network_error: 1 });
});

it('L20 AC 30: retain a cached fallback until the overlapping repository refresh finishes', async () => {
  let release: () => void = () => {};
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  let ready = false;
  let stale = false;
  const f = fixture(async (_req, path) => {
    if (path.endsWith('/actions/runs')) {
      ready = true;
      await pending;
      return Response.json({ workflow_runs: [] });
    }
    return stale ? new Response(null, { status: 503 }) : Response.json([]);
  });
  const issues = () => f.events.poll(f.repoId, 'issues');
  await issues();
  const job = () =>
    f.db.conn
      .prepare('select state from sync_jobs where id=?')
      .pluck()
      .get('forge:' + f.repoId);
  const changes: unknown[] = [];
  f.domainBus.on('sync_job.changed', () => changes.push(job()));
  const peer = f.events.poll(f.repoId, 'pipelines');
  try {
    await expect.poll(() => ready).toBe(true);
    stale = true;
    await issues();
    expect(changes).toEqual(['running']);
  } finally {
    release();
    await peer;
  }
  expect.soft(changes).toEqual(['running', 'failing']);
  stale = false;
  await issues();
  expect(changes).toEqual(['running', 'failing', 'running', 'idle']);
});

it('L20 AC 30: a rejected job start leaves no pending refresh behind', async () => {
  const f = fixture(() => Response.json([]));
  const changes: unknown[] = [];
  f.domainBus.on('sync_job.changed', () =>
    changes.push(
      f.db.conn
        .prepare('select state from sync_jobs where id=?')
        .pluck()
        .get('forge:' + f.repoId),
    ),
  );
  const refresh = () => f.events.poll(f.repoId, 'issues');
  const failed = new Error('fixture cannot begin the job');
  const write = vi.spyOn(f.db, 'write').mockImplementationOnce(() => {
    throw failed;
  });
  try {
    await expect(refresh()).rejects.toBe(failed);
    expect(f.send).not.toHaveBeenCalled();
    expect(changes).toEqual([]);
  } finally {
    write.mockRestore();
  }
  await refresh();
  expect(changes).toEqual(['running', 'idle']);
});
