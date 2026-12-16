import { mkdirSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { defaultRoutes, startFakeProviderServer } from '../../../../test/fake-provider-http';
import { desktopFixture, turn } from './m4-fixture';

const desktop = desktopFixture(() => startFakeProviderServer([...defaultRoutes]));
it.each(['sub', 'one/two/three'])(
  'L14 AC 12: move_path preserves a revised artifact under %s',
  async (dir) => {
    const t = await desktop();
    const { agent, conversationId } = await t.chat('Mover', 'auto-edit');
    const path = 'draft.md';
    const root = realpathSync.native(agent.storage.outputDir);
    mkdirSync(join(root, dir), { recursive: true });
    const call = async (name: string, args: object) => {
      await t.load([turn([{ toolCall: { name, args } }]), turn([{ text: 'Done.' }])]);
      const {
        value: { runId },
      } = await t.client.sessions.send({
        conversationId,
        text: 'Save',
        uploadIds: [],
        delivery: 'queue',
      });
      await t.waitForRun(runId);
      expect(
        t.db.prepare('select status,error_code from tool_calls where run_id=?').get(runId),
      ).toMatchObject({ status: 'done' });
    };
    for (const content of ['Draft', 'Revised'])
      await call('create_artifact', {
        title: 'Draft',
        type: 'markdown',
        summary: 'Plan',
        path,
        content,
      });
    const list = async () =>
      (await t.client.artifacts.list({ agentId: agent.id, limit: 20 })).items;
    const [first] = await list();
    if (!first) throw new Error('Missing original');
    const before = await t.client.artifacts.get({ id: first.id });
    expect(before.versions).toHaveLength(2);
    await call('move_path', { from: path, to: dir + '/' + path });
    expect(await list()).toMatchObject([
      { id: first.id, path: join(root, dir, path), origin: first.origin },
    ]);
    const after = await t.client.artifacts.get({ id: first.id });
    expect(after.versions).toEqual(before.versions);
    expect(
      t.db.prepare('select count(*) from artifacts where agent_id=?').pluck().get(agent.id),
    ).toBe(1);
  },
);
