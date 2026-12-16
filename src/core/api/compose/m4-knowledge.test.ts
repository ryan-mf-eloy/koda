import { describe, expect, it } from 'vitest';
import {
  OLLAMA_SHOW,
  defaultRoutes,
  startFakeProviderServer,
} from '../../../../test/fake-provider-http';
import { pdf } from '../../../../test/fixtures/scanned-pdf';
import { desktopFixture, POLL, turn, upload, type Desktop } from './m4-fixture';

const desktop = desktopFixture(() =>
  startFakeProviderServer([
    (req) =>
      req.path === '/api/show'
        ? {
            status: 200,
            json: { ...OLLAMA_SHOW, capabilities: [...OLLAMA_SHOW.capabilities, 'vision'] },
          }
        : undefined,
    ...defaultRoutes,
  ]),
);

async function add(t: Desktop, agentId: string, pages: number) {
  const file = await upload(t.client, 'scan.pdf', pdf(pages, pages));
  const {
    value: { items, skipped },
  } = await t.client.knowledge.addFiles({
    agentId,
    uploads: [file],
    readImages: 'model',
    ocrModelId: t.model.modelId,
  });
  expect(skipped).toEqual([]);
  expect(items).toHaveLength(1);
  return { id: items[0]!.id, blobId: file.blobId };
}

function chunks(t: Desktop, id: string) {
  return t.db
    .prepare('SELECT id FROM knowledge_chunks WHERE item_id=? ORDER BY id')
    .pluck()
    .all(id);
}

async function awaitStatus(t: Desktop, id: string, mode: 'indexed' | 'confirm') {
  await expect
    .poll(async () => {
      t.clock.advance(0);
      const item = await t.client.knowledge.get({ id });
      return item.paused?.reason ?? item.status;
    }, POLL)
    .toBe(mode);
  expect(t.db.inTransaction).toBe(false);
}

const ledger = (t: Desktop) =>
  t.db.prepare("SELECT status,agent_id FROM usage_events WHERE purpose='ocr'").all();

describe('L13 §5.4 real upload, PDF worker, admission and usage', { timeout: 60_000 }, () => {
  it('keeps a 201-page scan paused across reboot without invoking the model or charging a page', async () => {
    const t = await desktop();
    const { agent } = await t.chat();
    await t.load([turn([{ text: 'No request is authorized.' }])]);
    const { id } = await add(t, agent.id, 201);
    await awaitStatus(t, id, 'confirm');
    const check = async () => {
      const item = await t.client.knowledge.get({ id });
      expect(item.paused).toMatchObject({ reason: 'confirm', tokens: 0 });
      expect(chunks(t, id)).toEqual([]);
      expect(ledger(t)).toEqual([]);
      expect(item.docs.items).toEqual([]);
    };
    expect(await t.calls()).toHaveLength(0);
    await check();
    await t.restart();
    await t.load([turn([{ text: 'Still waiting for confirmation.' }])]);
    await awaitStatus(t, id, 'confirm');
    await check();
    expect(await t.calls()).toHaveLength(0);
  });

  it('resumes a queued OCR job after a crash, charges one call, then removes the owner and index', async () => {
    const t = await desktop();
    const { agent } = await t.chat();
    const { id, blobId } = await add(t, agent.id, 1);
    const job = t.db
      .prepare("SELECT id FROM jobs WHERE dedup_key=? AND status='queued'")
      .pluck()
      .get('knowledge:' + id);
    expect(job).toEqual(expect.any(String));
    expect(ledger(t)).toEqual([]);
    await t.restart(true);
    await t.load([turn([{ text: 'Heliotrope observatory, inventory number 71.' }])]);
    await t.waitForJob(String(job));
    await awaitStatus(t, id, 'indexed');
    expect(await t.calls()).toHaveLength(1);
    const usage = [{ agent_id: agent.id, status: 'ok' }];
    expect(ledger(t)).toEqual(usage);
    const ids = chunks(t, id);
    expect(ids).toHaveLength(1);
    const input = { itemId: id, chunk: Number(ids[0]) };
    const chunk = await t.client.knowledge.chunk(input);
    expect(chunk.text).toContain('Heliotrope observatory');
    await t.restart();
    expect(chunks(t, id)).toEqual(ids);
    expect(await t.client.knowledge.chunk(input)).toEqual(chunk);
    await t.client.knowledge.remove({ ids: [id] });
    await expect
      .poll(() => {
        t.clock.advance(0);
        return chunks(t, id);
      }, POLL)
      .toEqual([]);
    await expect(t.client.knowledge.chunk(input)).rejects.toMatchObject({
      code: 'knowledge.not_found',
    });
    await expect(t.client.blobs.url({ blobId })).rejects.toMatchObject({ code: 'blob.forbidden' });
    expect(ledger(t)).toEqual(usage);
  });
});
