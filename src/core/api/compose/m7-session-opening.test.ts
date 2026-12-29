import { expect, it } from 'vitest';
import { defaultRoutes, startFakeProviderServer } from '../../../../test/fake-provider-http';
import type { WorkRunStart } from '../../engine';
import { connectSubscription } from './m6-codex-client-fixture';
import { channelDesktop } from './m7-channels-fixture';

/** Work for an agent on a command-line runtime whose run opens the session (L06 §5.3 rule 9). */

async function setup() {
  let codex: Awaited<ReturnType<typeof connectSubscription>> | undefined;
  const d = await channelDesktop(async () => {
    codex = await connectSubscription('codex', () => startFakeProviderServer([...defaultRoutes]));
    return codex.app;
  });
  if (!codex) throw new Error('no Codex');
  const { flag } = codex;
  const agent = d.rows<{ id: string; provider_id: string }>(
    "select a.id, a.provider_id from agents a join models m on m.id = a.model_id where m.slug = 'codex-fixture'",
  )[0];
  if (!agent) throw new Error('no Codex agent');
  const moss = agent.id;
  const { db } = d.runs.ctx;
  return {
    d,
    moss,
    flag,
    write: (sql: string, ...args: unknown[]) => db.write((tx) => tx.conn.prepare(sql).run(...args)),
    start: (conversationId: string, extra: Partial<WorkRunStart> = {}) =>
      db.write((tx) =>
        d.runs.work.start(tx, {
          trigger: 'task',
          purpose: 'chat',
          principal: 'system',
          unattended: false,
          instructionSource: 'owner',
          modeCap: null,
          chainDepth: 0,
          depth: 0,
          parentRunId: null,
          rootRunId: null,
          retryOfRunId: null,
          taskId: null,
          automationRunId: null,
          lenderRunId: null,
          agentId: moss,
          conversationId,
          session: 'active',
          taint: [],
          message: { author: { kind: 'system' }, blocks: [{ type: 'text', markdown: 'Row' }] },
          idempotencyKey: null,
          ...extra,
        }),
      ),
  };
}

it('R4190: a CLI agent that leads or takes part starts work in a session of its own', async () => {
  const { d, moss, start } = await setup();
  const ada = await d.agent('Ada');
  for (const team of [await d.channel([moss, ada]), await d.channel([ada, moss])]) {
    const result = start(team);
    if (result.status !== 'queued') throw new Error(result.status);
    d.runs.scheduler.pass();
    await d.t.waitForRun(result.runId);
    expect(d.rows('select runtime from runs where id = ?', result.runId)).toEqual([
      { runtime: 'codex' },
    ]);
    // The next one asks for an empty session while this one has work.
    const next = start(team);
    expect(next.status).toBe('queued');
    expect(start(team, { session: 'fresh' })).toMatchObject({
      status: 'refused',
      code: 'conversation.busy',
    });
    await d.settled();
    expect(start(team, { session: 'fresh' }).status).toBe('queued');
    await d.settled();
  }
});

it('R4190: every other condition of the runtime still refuses, and nothing is written', async () => {
  const { d, moss, start, flag, write } = await setup();
  const ada = await d.agent('Ada');
  const own = await d.channel([moss, ada]);
  const foreign = await d.channel([ada]);
  const count = () =>
    d.rows('select (select count(*) from runs) r, (select count(*) from sessions) s');
  const before = count();
  const refused = (conversationId: string, code: string, extra: Partial<WorkRunStart> = {}) => {
    expect(start(conversationId, extra)).toMatchObject({ status: 'refused', code });
    expect(count()).toEqual(before);
  };
  refused(foreign, 'runtime.blocked_by_policy');
  write('update conversations set deleted_at = 1 where id = ?', own);
  refused(own, 'conversation.not_found');
  write('update conversations set deleted_at = null where id = ?', own);
  write("update provider_credentials set status = 'signed-out' where kind = 'cli'");
  // The agent directory offers no model of a login that is signed out.
  refused(own, 'agent.no_model', { unattended: true });
  write("update provider_credentials set status = 'ok' where kind = 'cli'");
  await flag(false);
  refused(own, 'runtime.disclosure_required');
  await flag(true);
  expect(start(own).status).toBe('queued');
  await d.settled();
});
