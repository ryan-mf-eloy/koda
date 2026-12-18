import { expect, it } from 'vitest';
import { defaultRoutes, startFakeProviderServer } from '../../../../test/fake-provider-http';
import { desktopFixture, POLL } from './m4-fixture';
import { gitLabProject } from './m6-gitlab-project-fixture';

const desktop = desktopFixture(() => startFakeProviderServer([...defaultRoutes]));

it.each(['issues', 'pipelines'] as const)(
  'L20 AC 30: preserve independent refresh results when %s completes first',
  async (first) => {
    let retry = false;
    let started = false;
    let resume: () => void = () => {};
    const delayed = new Promise<void>((resolve) => {
      resume = resolve;
    });
    const { app, code, repoId } = await gitLabProject(desktop, 'sha256', async (request, path) => {
      if (request.method !== 'GET' || !['/issues', '/pipelines'].includes(path))
        return new Response(null, { status: 404 });
      if (!retry && path !== '/' + first) {
        started = true;
        await delayed;
      }
      return !retry && path === '/issues' ? new Response(null, { status: 503 }) : Response.json([]);
    });
    const job = () =>
      app.db
        .prepare(
          'select state,last_error,network_error,next_due_at,last_success_at from sync_jobs where id=?',
        )
        .get('forge:' + repoId);
    const resources = () =>
      app.db
        .prepare(
          'select resource,last_status,last_error,backoff_ms,next_poll_at from forge_sync where repo_id=? order by resource',
        )
        .all(repoId);
    const refresh = (resource: 'issues' | 'pipelines') => code.refreshForge({ repoId, resource });
    const success = async () => {
      const { value } = await refresh('pipelines');
      expect(value).toEqual({ ok: true });
    };
    const failure = () =>
      expect(refresh('issues')).rejects.toMatchObject({ code: 'forge.unavailable' });
    const pending = first === 'issues' ? success() : failure();
    try {
      await expect.poll(() => started, POLL).toBe(true);
      if (first === 'issues') await failure();
      else await success();
      expect(job()).toMatchObject({ state: 'running' });
    } finally {
      resume();
      await pending;
    }
    const now = app.clock.now();
    expect.soft(resources()).toEqual([
      {
        resource: 'issues',
        last_status: 503,
        last_error: 'forge.unavailable',
        backoff_ms: 30000,
        next_poll_at: now + 30000,
      },
      {
        resource: 'pipelines',
        last_status: 200,
        last_error: null,
        backoff_ms: 0,
        next_poll_at: now + 60000,
      },
    ]);
    expect.soft(job()).toMatchObject({
      state: 'failing',
      last_error: 'forge.unavailable',
      network_error: 0,
      next_due_at: now + 30000,
    });
    retry = true;
    expect((await refresh('issues')).value).toEqual({ ok: true });
    expect(job()).toEqual({
      state: 'idle',
      last_error: null,
      network_error: 0,
      last_success_at: now,
      next_due_at: now + 60000,
    });
    expect((await code.forgeStatus({ repoId })).state).toBe('ok');
  },
);
