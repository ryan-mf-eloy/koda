import { mkdirSync, writeFileSync } from 'node:fs';
import { join, sep } from 'node:path';
import { expect, it } from 'vitest';
import { defaultRoutes, startFakeProviderServer } from '../../../../test/fake-provider-http';
import { desktopFixture, type Desktop } from './m4-fixture';

const desktop = desktopFixture(() => startFakeProviderServer([...defaultRoutes]));

async function recount(t: Desktop, agentId: string) {
  const {
    value: { jobId },
  } = await t.client.storage.recount({ agentId });
  await t.waitForJob(jobId);
  return t.db
    .prepare('SELECT artifacts_bytes FROM agent_storage_usage WHERE agent_id=?')
    .pluck()
    .get(agentId);
}

it(
  'L10 §5.7 recount sees current output bytes without double charging or mixing agent folders',
  { timeout: 45_000 },
  async () => {
    const t = await desktop();
    const { agent: a } = await t.chat('North');
    const { agent: b } = await t.chat('South');
    for (const agent of [a, b]) {
      expect(agent.storage.outputDir.startsWith(t.home + sep)).toBe(true);
      mkdirSync(agent.storage.outputDir, { recursive: true });
    }
    const north = join(a.storage.outputDir, 'observations.bin');
    const south = join(b.storage.outputDir, 'observations.bin');
    writeFileSync(north, Buffer.alloc(91));
    writeFileSync(south, Buffer.alloc(43));
    expect(await recount(t, a.id)).toBe(91);
    expect(await recount(t, b.id)).toBe(43);
    writeFileSync(north, Buffer.alloc(7));
    await t.restart();
    expect(await recount(t, a.id)).toBe(7);
    expect(await recount(t, b.id)).toBe(43);
    expect(await recount(t, a.id)).toBe(7);
    const current = await t.client.agents.storage({ id: a.id, recount: true });
    expect(current).toMatchObject({
      breakdown: { artifacts: 7 },
      recountedAt: expect.any(String),
      outputDir: a.storage.outputDir,
    });
    expect(current.usedBytes).toBe(Object.values(current.breakdown).reduce((sum, n) => sum + n, 0));
  },
);
