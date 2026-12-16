import { expect, it } from 'vitest';
import { testKernel } from '../kernel/testing';
import { createLocalInference } from './local-inference';

function fixture() {
  const { clock } = testKernel();
  const script = `
 import {parentPort} from 'node:worker_threads';
 parentPort.on('message',({op,texts})=>{
 if(op==='ocr')return;
 if(texts[0]==='invalid')parentPort.postMessage([new Float32Array(2)]);
 else parentPort.postMessage([new Float32Array(384)]);
 });
 `;
  const local = createLocalInference({
    workerUrl: new URL('data:text/javascript,' + encodeURIComponent(script)),
    clock,
    cacheDir: 'unused',
  });
  return { clock, local };
}
it('discards failed channels, prioritizes interactive queries between batches and recovers after abort', async ({
  onTestFinished,
}) => {
  const { local } = fixture();
  onTestFinished(() => local.close());
  const c = new AbortController();
  await expect(local.embed(['invalid'], 'query', c.signal)).rejects.toMatchObject({
    code: 'embedding.unavailable',
  });
  const order: string[] = [];
  const calls = ['first', 'next', 'interactive'].map(async (id) => {
    await local.embed([id], id === 'interactive' ? 'query' : 'passage', c.signal);
    order.push(id);
  });
  await Promise.all(calls);
  expect(order).toEqual(['first', 'interactive', 'next']);
  const task = local.ocr(Uint8Array.of(1), c.signal);
  c.abort();
  await expect(task).rejects.toMatchObject({ code: 'embedding.unavailable' });
  await expect(local.embed(['ok'], 'query', new AbortController().signal)).resolves.toHaveLength(1);
});
it('bounds OCR page processing with an injected timer', async ({ onTestFinished }) => {
  const { local, clock } = fixture();
  onTestFinished(() => local.close());
  const task = local.ocr(Uint8Array.of(1), new AbortController().signal);
  await Promise.resolve();
  clock.advance(59999);
  expect(clock.pendingTimers()).toBe(1);
  clock.advance(1);
  await expect(task).rejects.toMatchObject({ code: 'embedding.unavailable' });
  expect(clock.pendingTimers()).toBe(0);
});
