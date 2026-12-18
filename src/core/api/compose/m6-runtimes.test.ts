import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { summary } from '../../../../test/fixtures/m5-workload';
import { defaultRoutes, startFakeProviderServer } from '../../../../test/fake-provider-http';
import { tableForm } from '../../../../test/fixtures/agent-validation-table';
import { shellQuote } from '../../sandbox';
import { desktopFixture, type Desktop } from './m4-fixture';

const kind = 'claude-cli';
const server = () => startFakeProviderServer([...defaultRoutes]);
const desktop = desktopFixture(server);
const isolated = desktopFixture(server, undefined, undefined, (home) => ({
  discovery: 'path',
  env: { HOME: home, PATH: home },
  helper: () => ({ command: process.execPath, args: [join(home, 'peer.mjs')] }),
}));

async function newSession(app: Desktop, conversationId: string) {
  return (await app.client.sessions.clear({ conversationId })).value.sessionId;
}

it('L05 AC 1, L09 AC 34: guardrails.enforcement binds the runtime to the actual session participant', async () => {
  const app = await desktop();
  const first = await app.chat('First'),
    second = await app.chat('Second');
  const agentId = first.agent.id;
  expect(
    (
      await app.client.guardrails.enforcement({
        agentId,
        sessionId: await newSession(app, first.conversationId),
      })
    ).runtime,
  ).toBe('native');
  await expect(
    app.client.guardrails.enforcement({
      agentId,
      sessionId: await newSession(app, second.conversationId),
    }),
  ).rejects.toMatchObject({ code: 'runtime.blocked_by_policy' });
});

it('L05 AC 4: isolated Core returns honest subscription options and cannot silently find a local installation', async () => {
  const { client } = await desktop();
  expect((await client.runtimes.detect({ kind })).value[0]).toMatchObject({
    kind,
    installed: false,
    flagEnabled: false,
  });
  expect(await client.providers.subscriptionOptions({})).toContainEqual(
    expect.objectContaining({ runtime: kind, installed: false, signedIn: false }),
  );
  await expect(
    client.runtimes.setFlag({ kind, enabled: true, disclosureVersion: 1 }),
  ).rejects.toMatchObject({ code: expect.stringMatching(/^runtime\./) });
});

async function connected() {
  const app = await isolated();
  const peer = join(app.home, 'peer.mjs');
  writeFileSync(
    peer,
    `
import {createInterface} from 'node:readline';
import {appendFileSync, existsSync} from 'node:fs';
const marker=new URL('received',import.meta.url);
const emit=(frame)=>console.log(JSON.stringify(frame));
const lines=createInterface({input:process.stdin});
for await (const line of lines) {
 const msg=JSON.parse(line);
 if(msg.type!=='user')continue;
 const expensive=!existsSync(marker)&&msg.message.content.includes('Spend one run budget');
 appendFileSync(marker,String(process.pid)+'\\n');
 emit({type:'stream_event',event:{type:'content_block_delta',index:0,delta:{type:'text_delta',text:'test response'}}});
 emit({type:'result',subtype:'success',is_error:false,total_cost_usd:expensive?5:0.01,usage:{input_tokens:12,output_tokens:2}});
}
`,
  );
  writeFileSync(
    join(app.home, 'claude'),
    `#!/bin/sh
case "$1" in
 --version) echo '2.1.351 (Claude Code)';;
 --help) echo '--effort --permission-prompt-tool auth status';;
 auth) echo '{"loggedIn":true,"email":"fixture@example.test"}';;
 *) exec ${shellQuote(process.execPath)} ${shellQuote(peer)} "$@";;
esac
`,
    { mode: 0o700 },
  );
  const { client } = app;
  expect((await client.runtimes.detect({ kind })).value[0]).toMatchObject({
    installed: true,
    supported: true,
  });
  const p = (await client.providers.list({})).find((row) => row.brand === 'anthropic');
  if (!p) throw new Error('No Anthropic provider');
  const connectionId = p.id;
  const activate = (enabled: boolean) =>
    client.runtimes.setFlag({ kind, enabled, disclosureVersion: 1 });
  await activate(true);
  const login = (
    await client.providers.addCredential({ connectionId, kind: 'cli', label: 'Isolated' })
  ).value;
  expect(login).toMatchObject({ kind: 'cli', status: 'ok' });
  const models = await client.providers.models({ connectionId });
  const model = models.find((row) => row.slug === 'sonnet');
  if (!model) throw new Error('Missing CLI model');
  if (!model.enabled) await client.providers.setModelEnabled({ modelId: model.id, enabled: true });
  const form = tableForm(connectionId, { name: 'Runtime', modelId: model.id });
  const agentId = (await client.agents.create({ form })).value.id;
  const dm = (await client.conversations.create({ kind: 'dm', agentIds: [agentId] })).value;
  const target = { agentId };

  return { app, client, target, activate, conversationId: dm.id };
}

it.skipIf(process.platform === 'win32')(
  'L05 AC 11, L09 §5.13: ask at the exact equivalent limit then resume only after an extension',
  async () => {
    const { app, client, conversationId } = await connected();
    const {
      value: { runId },
    } = await send(app, conversationId, 'Spend one run budget');
    await app.waitForRun(runId, 'waiting_approval');
    const card = (await client.approvals.list({ state: 'pending' })).items.find(
      (item) => item.runId === runId && item.kind === 'budget',
    );
    expect(card).toBeDefined();
    if (!card) throw new Error('Expected a budget decision');
    expect(received(app)).toHaveLength(1);
    expect(
      app.db.prepare('select equivalent_micro from usage_events where run_id=?').pluck().all(runId),
    ).toEqual([5_000_000]);
    await client.approvals.answer({ approvalId: card.id, answer: 'extend' });
    await app.waitForRun(runId);
    expect(received(app)).toHaveLength(2);
    expect(
      app.db
        .prepare('select sum(equivalent_micro) from usage_events where run_id=?')
        .pluck()
        .get(runId),
    ).toBe(5_010_000);
    expect(await app.calls()).toHaveLength(0);
  },
);

it.runIf(process.platform !== 'win32' && process.env['KODA_RUNTIME_BENCH'] === 'local')(
  'L05 §8: a kept process completes the next local turn in one second',
  { timeout: 60000 },
  async ({ annotate }) => {
    const { app, conversationId } = await connected();
    const samples = [];
    for (let i = 0; i <= 20; i++) {
      const before = performance.now();
      const {
        value: { runId },
      } = await send(app, conversationId, 'A short question ' + i);
      app.clock.advance(0);
      expect(await app.terminalRun(runId)).toBe('completed');
      samples.push(performance.now() - before);
    }
    const stats = summary(samples);
    const worst = Math.max(...samples.slice(1));
    await annotate(JSON.stringify({ stats, worst }));
    const calls = received(app);
    expect(calls).toHaveLength(21);
    expect(new Set(calls).size).toBe(1);
    expect(worst).toBeLessThanOrEqual(1000);
  },
);

function received(app: Desktop) {
  return readFileSync(join(app.home, 'received'), 'utf8').trim().split('\n');
}

function send(app: Desktop, conversationId: string, text: string) {
  return app.client.sessions.send({ conversationId, text, delivery: 'queue', uploadIds: [] });
}

it.skipIf(process.platform === 'win32')(
  'L05 AC 4, L05 AC 18, L04 AC 19: host discovery, subscription, agent policy and revocation share one installation',
  async () => {
    const { app, client, target: agent, activate, conversationId } = await connected();
    const target = { ...agent, sessionId: await newSession(app, conversationId) };
    expect(await client.runtimes.capabilities(target)).toMatchObject({
      models: expect.arrayContaining(['sonnet']),
      resume: true,
    });
    const view = await client.guardrails.enforcement(target);
    expect(view.runtime).toBe(kind);
    expect(view.rows.length).toBeGreaterThan(0);
    expect(await client.providers.subscriptionOptions({})).toContainEqual(
      expect.objectContaining({ runtime: kind, signedIn: true, flagEnabled: true }),
    );
    await activate(false);
    expect(await client.providers.subscriptionOptions({})).toContainEqual(
      expect.objectContaining({ runtime: kind, flagEnabled: false }),
    );
    expect(await app.calls()).toHaveLength(0);
  },
);

it.skipIf(process.platform === 'win32')(
  'L05 §8: two subscription turns reuse one isolated process and both write actual usage',
  async () => {
    const { app, conversationId } = await connected();
    for (const text of ['Hello', 'Continue']) {
      const {
        value: { runId },
      } = await send(app, conversationId, text);
      await app.waitForRun(runId);
      expect(
        app.db
          .prepare(
            'select runtime,source,equivalent_micro,billed_micro from usage_events where run_id=?',
          )
          .all(runId),
      ).toEqual([
        { runtime: kind, source: 'subscription', equivalent_micro: 10000, billed_micro: 0 },
      ]);
    }
    const calls = received(app);
    expect(calls).toHaveLength(2);
    expect(new Set(calls).size).toBe(1);
    expect(await app.calls()).toHaveLength(0);
  },
);
