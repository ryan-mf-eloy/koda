import { it, expect, afterEach, vi } from 'vitest';
import { migratedTestDb, seedToolRun } from '../db/testing';
import { harness, caller } from './test-harness';
import { KnowledgeIdSchema } from '@koda/contracts/entities/knowledge';
import { createKnowledge } from './index';
import { writeZip } from '../storage';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pdf, pcm } from './workload-data';
const clean: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const done of clean.splice(0).reverse()) await done();
});
function setup() {
  const t = migratedTestDb(),
    run = seedToolRun(t),
    h = harness(t, run, clean);
  const k = createKnowledge(h.d);
  clean.push(k.close);
  const s = k.service;
  async function file(name: string, mime: string, bytes: Uint8Array | string, opts: object = {}) {
    const uploads = [await h.upload(name, mime, bytes)];
    const result = await s.addFiles({ agentId: run.agentId, uploads, ...opts }, caller);
    const id = KnowledgeIdSchema.parse(result.value.items[0]?.id);
    await h.drain();
    return s.get({ id }, caller);
  }
  return { ...h, k, s, file };
}
it('L13 AC 1: production workers convert PDF, HTML, DOCX and CSV and persist their Markdown', async () => {
  const h = setup();
  const file = join(h.t.dir, 'fixture.docx');
  await writeZip(file, [
    {
      name: '[Content_Types].xml',
      bytes: Buffer.from(
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
      ),
    },
    {
      name: 'word/document.xml',
      bytes: Buffer.from(
        '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Postal city</w:t></w:r></w:p></w:body></w:document>',
      ),
    },
  ]);
  const statuses = [
    await h.file('one.pdf', 'application/pdf', pdf(2)),
    await h.file(
      'two.html',
      'text/html',
      '<article><h1>Heading</h1><p>Postal city page</p></article>',
    ),
    await h.file('three.docx', 'application/zip', await readFile(file)),
    await h.file('four.csv', 'text/csv', 'a,b\nPostal,city'),
  ];
  expect(statuses.map((i) => i.status)).toEqual(Array(4).fill('indexed'));
  expect(await h.k.retrieve(h.query)).toHaveLength(4);
});
it('L13 AC 2: empty scans fail, mixed PDFs warn, opted-in scans use recognised headings and provider OCR pauses above 200 pages', async () => {
  const h = setup();
  const empty = await h.file('blank.pdf', 'application/pdf', pdf(1, 1));
  expect(empty).toMatchObject({
    status: 'failed',
    error: { key: expect.stringContaining('knowledge.empty') },
  });
  const partial = await h.file('partial.pdf', 'application/pdf', pdf(2, 1));
  expect(partial.warnings).toContainEqual({
    key: expect.stringContaining('knowledge.no_text_layer'),
  });
  h.d.embeddings.ocr = vi.fn(async () => 'postal recognition');
  const id = KnowledgeIdSchema.parse(empty.id);
  await h.s.setMediaReading({ id, readImages: 'local' }, caller);
  await h.drain();
  expect((await h.k.retrieve(h.query)).some((r) => r.headingPath.includes('(recognised)'))).toBe(
    true,
  );
  const large = await h.file('large.pdf', 'application/pdf', pdf(300, 300), {
    readImages: 'model',
    ocrModelId: 'vision',
  });
  expect(large.paused?.reason).toBe('confirm');
  expect(h.d.recognise).not.toHaveBeenCalled();
  const small = await h.file('small.pdf', 'application/pdf', pdf(2, 2), {
    readImages: 'model',
    ocrModelId: 'vision',
  });
  expect(small.status).toBe('indexed');
  expect(h.d.recognise).toHaveBeenCalledTimes(2);
});
it('L13 AC 3: off rejects an image, enabled reading indexes it and audio transcribes ten-minute segments', async () => {
  const h = setup();
  const { default: sharp } = await import('sharp');
  const png = await sharp({ create: { width: 8, height: 8, channels: 3, background: 'blue' } })
    .png()
    .toBuffer();
  await expect(h.file('i.png', 'image/png', png)).rejects.toMatchObject({
    code: 'knowledge.needs_reading',
  });
  h.d.embeddings.ocr = vi.fn(async () => 'invoice');
  expect((await h.file('i.png', 'image/png', png, { readImages: 'local' })).status).toBe('indexed');
  expect((await h.file('audio.wav', 'audio/wav', pcm(601), { transcribeMedia: true })).status).toBe(
    'indexed',
  );
  expect(h.d.transcribeSegment).toHaveBeenCalledTimes(2);
});
