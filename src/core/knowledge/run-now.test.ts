import { afterEach, expect, it } from 'vitest';
import { migratedTestDb, seedToolRun } from '../db/testing';
import { createKnowledge } from './index';
import { caller, harness } from './test-harness';

const end: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const close of end.splice(0).reverse()) await close();
});

it('L22 §5.6: syncs links and folders on request, never an upload or a paused item', async () => {
  const t = migratedTestDb();
  const run = seedToolRun(t);
  const h = harness(t, run, end);
  const k = createKnowledge(h.d);
  end.push(k.close);
  await h.model();
  const link = async (path: string) =>
    (await k.service.addLink({ agentId: run.agentId, url: `https://example.test/${path}` }, caller))
      .value.id;
  const page = await link('page');
  const failed = await link('failed');
  const paused = await link('paused');
  await k.service.addFiles(
    { agentId: run.agentId, uploads: [await h.upload('notes.txt', 'text/plain', 'postal')] },
    caller,
  );
  await h.drain();
  const status = (id: string) =>
    t.db.conn.prepare('select status from knowledge_items where id = ?').pluck().get(id);
  const set = t.db.conn.prepare('update knowledge_items set status = ? where id = ?');
  set.run('failed', failed);
  set.run('paused', paused);

  expect(k.sync.runNow([`knowledge:${paused}`])).toEqual({ started: 0 });
  expect(k.sync.runNow([`knowledge:${page}`])).toEqual({ started: 1 });
  expect(status(page)).toBe('syncing');
  // The page is at work already, so only the failed one starts.
  expect(k.sync.runNow()).toEqual({ started: 2 });
  expect(status(failed)).toBe('syncing');
  expect(status(paused)).toBe('paused');
  await h.drain();
  expect([status(page), status(failed)]).toEqual(['indexed', 'indexed']);
});
