import { mkdirSync, writeFileSync } from 'node:fs';
import { join, sep } from 'node:path';
import { performance } from 'node:perf_hooks';
import { setImmediate as tick } from 'node:timers/promises';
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

it(
  'L10 §8 allows reads while an output walk crosses the 500-entry worker batch',
  { timeout: 45_000 },
  async ({ annotate }) => {
    const t = await desktop();
    const { agent } = await t.chat();
    const root = agent.storage.outputDir;
    expect(root.startsWith(t.home + sep)).toBe(true);
    // Excluded from artifact indexing, still billable as untracked output.
    const folder = join(root, 'node_modules');
    mkdirSync(folder, { recursive: true });
    const files = 501;
    for (let index = 0; index < files; index++)
      writeFileSync(join(folder, String(index)), Buffer.alloc(64));
    const status = t.db.prepare('SELECT status FROM jobs WHERE id=?').pluck();
    const samples: number[] = [];
    let overlappingReads = 0;
    for (let run = 0; run <= 20; run++) {
      const start = performance.now();
      const {
        value: { jobId },
      } = await t.client.storage.recount({ agentId: agent.id });
      const finished = t.waitForJob(jobId);
      await tick();
      const running = status.get(jobId) === 'leased';
      expect(t.db.inTransaction).toBe(false);
      const other = await t.other.agents.get({ id: agent.id });
      if (running && status.get(jobId) === 'leased') overlappingReads++;
      await finished;
      samples.push(performance.now() - start);
      expect(other.name).toBe(agent.name);
      expect(
        t.db
          .prepare('SELECT artifacts_bytes FROM agent_storage_usage WHERE agent_id=?')
          .pluck()
          .get(agent.id),
      ).toBe(files * 64);
    }
    expect(overlappingReads).toBeGreaterThan(0);
    await annotate(
      JSON.stringify({
        files,
        overlappingReads,
        firstMs: samples[0],
        subsequentMs: samples.slice(1),
      }),
    );
  },
);

it('L10 §5.7 first read after restart hides a fresh total from a different signed output folder', async () => {
  const t = await desktop();
  const { agent } = await t.chat();
  const outputDir = join(t.home, 'Koda', 'custom');
  mkdirSync(outputDir, { recursive: true });
  writeFileSync(join(outputDir, 'live'), Buffer.alloc(287));
  await t.client.agents.update({ id: agent.id, rev: agent.rev, patch: { storage: { outputDir } } });
  expect(await recount(t, agent.id)).toBe(287);
  t.db.prepare('update agents set output_dir=? where id=?').run(t.home, agent.id);
  await t.restart();
  const { storage } = await t.client.agents.get({ id: agent.id });
  expect(storage.outputDir).not.toBe(t.home);
  expect(storage.outputDir).not.toBe(outputDir);
  expect(storage).toMatchObject({ usedBytes: null, status: null });
  const verified = await t.client.agents.storage({ id: agent.id });
  expect(verified.breakdown.artifacts).toBe(0);
  expect((await t.client.agents.get({ id: agent.id })).storage.usedBytes).toBe(verified.usedBytes);
});
