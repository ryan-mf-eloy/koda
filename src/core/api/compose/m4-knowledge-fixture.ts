import { expect } from 'vitest';
import { pdf } from '../../../../test/fixtures/scanned-pdf';
import { POLL, upload, type Desktop } from './m4-fixture';

export async function addScan(
  t: Desktop,
  agentId: string,
  pages: number,
  ocrModelId = t.model.modelId,
) {
  const file = await upload(t.client, 'scan.pdf', pdf(pages, pages));
  const {
    value: { items, skipped },
  } = await t.client.knowledge.addFiles({
    agentId,
    uploads: [file],
    readImages: 'model',
    ocrModelId,
  });
  expect(skipped).toEqual([]);
  expect(items).toHaveLength(1);
  return { id: items[0]!.id, blobId: file.blobId };
}

export function chunks(t: Desktop, id: string) {
  return t.db
    .prepare('SELECT id FROM knowledge_chunks WHERE item_id=? ORDER BY id')
    .pluck()
    .all(id);
}

export async function awaitStatus(t: Desktop, id: string, mode: 'indexed' | 'confirm') {
  await expect
    .poll(async () => {
      t.clock.advance(0);
      const item = await t.client.knowledge.get({ id });
      return item.paused?.reason ?? item.status;
    }, POLL)
    .toBe(mode);
  expect(t.db.inTransaction).toBe(false);
}

export const ocrLedger = (t: Desktop) =>
  t.db.prepare("SELECT status,agent_id FROM usage_events WHERE purpose='ocr'").all();
