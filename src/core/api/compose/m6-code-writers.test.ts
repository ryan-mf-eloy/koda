import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, it, onTestFinished, vi } from 'vitest';
import { defaultRoutes, startFakeProviderServer } from '../../../../test/fake-provider-http';
import * as wiring from './m3';
import { desktopFixture, turn, type Desktop } from './m4-fixture';
import { call, done } from './m4-proposal-fixture';
import { localCheckout } from './m6-checkout-fixture';

const desktop = desktopFixture(() => startFakeProviderServer([...defaultRoutes]));
function project(t: Desktop, host: string, subdir?: string) {
  return localCheckout(
    t,
    'sha1',
    async ({ git }) => {
      await git('remote', 'add', 'origin', 'https://' + host + '/example/repo.git');
    },
    subdir,
  );
}

async function send(t: Desktop, worktreeId: string, name: string, mode: 'ask' | 'plan' = 'ask') {
  const { agent } = await t.chat(name);
  const { conversations, sessions } = t.client;
  const {
    value: { id: conversationId },
  } = await conversations.create({ kind: 'session', agentIds: [agent.id], worktreeId });
  await conversations.update({ id: conversationId, permissionMode: mode });
  const {
    value: { runId },
  } = await sessions.send({
    conversationId,
    text: 'Review this project for ' + name,
    uploadIds: [],
    delivery: 'queue',
  });
  return { runId, agentId: agent.id };
}
async function approve(t: Desktop, runId: string) {
  const { approvals } = t.client;
  const item = (await approvals.list({ state: 'pending' })).items.find((a) => a.runId === runId);
  if (!item) throw new Error('Missing local write approval');
  await approvals.answer({ approvalId: item.id, answer: 'allow-once' });
  await t.waitForRun(runId);
}
const write = (content: string) => turn([call('write_file', { path: 'result.md', content })]);

it('L20 AC 19 / L09 §5.11: hold only the next writer and isolate the two reviewed Git destinations', async () => {
  const opened = vi.spyOn(wiring, 'buildM3');
  onTestFinished(() => {
    opened.mockRestore();
  });
  const t = await desktop();
  const policy = opened.mock.results.at(-1)?.value?.egress;
  if (!policy) throw new Error('Missing egress policy');
  const origin = 'first.example.test',
    other = 'second.example.test';
  const a = await project(t, origin);
  const b = await project(t, other, 'another');
  const network = (v: { runId: string; agentId: string }, host: string) =>
    policy.decide({ ...v, host, port: 443 }).allow;
  await t.load([
    { when: { lastUserIncludes: 'project for First' }, ...write('one') },
    { when: { lastUserIncludes: 'project for Second' }, ...write('two') },
    { when: { lastUserIncludes: 'project for Reviewer' }, ...done },
    { when: { lastUserIncludes: 'project for Later' }, ...done },
    { when: { toolResultFor: 'write_file' }, ...done },
    { when: { toolResultFor: 'write_file' }, ...done },
  ]);
  const writer = await send(t, a.worktreeId, 'First');
  await t.waitForRun(writer.runId, 'waiting_approval');
  const waiting = await send(t, a.worktreeId, 'Later');
  await t.waitForRun(waiting.runId, 'held');
  const status = () =>
    t.db.prepare('select status,hold_reason from runs where id=?').get(waiting.runId);
  expect(status()).toMatchObject({ hold_reason: 'worktree-busy' });
  const reader = await send(t, a.worktreeId, 'Reviewer', 'plan');
  await t.waitForRun(reader.runId);
  expect(
    t.db.prepare("select id from checkpoints where run_id=? and kind='git'").get(reader.runId),
  ).toBeUndefined();
  const parallel = await send(t, b.worktreeId, 'Second');
  await t.waitForRun(parallel.runId, 'waiting_approval');
  expect([network(writer, origin), network(writer, other)]).toEqual([true, false]);
  expect([network(parallel, origin), network(parallel, other)]).toEqual([false, true]);
  expect(network(waiting, origin)).toBe(false);
  await approve(t, parallel.runId);
  expect(status()).toMatchObject({ status: 'held', hold_reason: 'worktree-busy' });
  await approve(t, writer.runId);
  await t.waitForRun(waiting.runId);
  expect(network(writer, origin)).toBe(false);
  expect(network(parallel, other)).toBe(false);
  expect(await readFile(join(a.root, 'result.md'), 'utf8')).toBe('one');
  expect(await readFile(join(b.root, 'result.md'), 'utf8')).toBe('two');
});
