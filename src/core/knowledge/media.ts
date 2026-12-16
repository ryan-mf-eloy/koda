import type { PausedEstimate } from '@koda/contracts/entities/memory';
import { KodaError } from '../kernel';
import type { KnowledgeDeps } from './ports';
import type { IngestWorker } from './worker';
import type { Item } from './records';
import { digest } from './fetch';
export type Runtime = KnowledgeDeps & { worker: IngestWorker };
export class Pause extends Error {
  constructor(readonly estimate: PausedEstimate) {
    super('knowledge.budget_paused');
  }
}
export interface Task {
  d: Runtime;
  i: Item;
  confirmed: boolean;
  signal: AbortSignal;
  warnings: Set<string>;
}
function stamp(ms: number) {
  return new Date(ms).toISOString().slice(11, 19);
}
export function needsReading(mime: string, images: string, media: boolean) {
  const kind =
    mime.startsWith('image/') && images === 'off'
      ? 'image'
      : /^(audio|video)\//.test(mime) && !media
        ? 'media'
        : null;
  if (kind) throw new KodaError('knowledge.needs_reading', { params: { kind } });
}
export function clearCheckpoints(d: KnowledgeDeps, id: string) {
  d.db.conn.prepare('DELETE FROM kernel_meta WHERE key GLOB ?').run('knowledge-media:' + id + ':*');
}
async function paid(
  task: Task,
  modelId: string,
  purpose: 'ocr' | 'transcription',
  amount: number,
  bytes: Uint8Array,
  part: number,
  read: () => Promise<string>,
) {
  const { i, d, signal } = task;
  const key =
    'knowledge-media:' +
    i.id +
    ':' +
    digest(JSON.stringify([modelId, purpose, digest(bytes), part]));
  const cached = d.meta.get(key);
  if (typeof cached === 'string') return cached;
  const args = { modelId, purpose, amount, agentId: i.agent_id };
  if (!(await d.permit(args)))
    throw new Pause({ reason: 'budget', tokens: 0, costMicro: d.estimateCost(args) });
  signal.throwIfAborted();
  const result = d.redactor.redact(await read()).text;
  signal.throwIfAborted();
  d.db.write((tx) => d.meta.set(tx, key, result));
  return result;
}
async function recognise(task: Task, image: Uint8Array, mime: string, page: number) {
  const { d, i, signal } = task;
  if (i.read_images === 'local') return d.embeddings.ocr(image, signal);
  const modelId = i.ocr_model_id;
  if (!modelId || !d.vision(modelId)) throw new KodaError('knowledge.ocr_model_invalid');
  return paid(task, modelId, 'ocr', 1, image, page, () =>
    d.recognise({ agentId: i.agent_id, modelId, image, mime, signal }),
  );
}
export async function pdfText(task: Task, bytes: Uint8Array) {
  const { d, i, signal } = task;
  const pages = (await d.media.pdf(bytes, undefined, signal))
    .split('\f')
    .map((text) => text.trim());
  const amount = pages.filter((t) => !t).length;
  if (i.read_images === 'model' && amount > 200 && !task.confirmed)
    throw new Pause({
      reason: 'confirm',
      tokens: 0,
      costMicro: d.estimateCost({
        agentId: i.agent_id,
        modelId: i.ocr_model_id!,
        purpose: 'ocr',
        amount,
      }),
    });
  for (const [index, text] of pages.entries()) {
    if (text) continue;
    if (i.read_images === 'off') {
      task.warnings.add('knowledge.no_text_layer');
      continue;
    }
    const page = index + 1;
    const image = await d.worker.render(bytes, page, signal);
    const value = await recognise(task, image, 'image/png', page);
    if (value.trim()) pages[index] = '# page ' + page + ' (recognised)\n' + value;
  }
  return pages.join('\n\n');
}
export async function imageText(task: Task, bytes: Uint8Array) {
  const image = await task.d.media.image(bytes, 'model-image', task.signal);
  const value = await recognise(task, image.data, image.mime, 1);
  return value.trim() ? '# image (recognised)\n' + value : '';
}
export async function transcript(task: Task, bytes: Uint8Array, mime: string) {
  const { d, i, signal } = task,
    agentId = i.agent_id;
  const model = d.voicePaths(agentId).transcription;
  if (!model) throw new KodaError('voice.unavailable');
  const clips = /^audio\/(x-)?wav$/.test(mime)
    ? await d.worker.wav(bytes, signal)
    : d.demux({ bytes, mime, signal });
  const parts: string[] = [];
  let end = 0;
  for await (const clip of clips) {
    const { startMs, endMs, audio } = clip;
    signal.throwIfAborted();
    const duration = endMs - startMs;
    if (startMs < end || !(duration > 0 && duration <= 600000) || endMs > 14400000)
      throw new KodaError('knowledge.too_large');
    end = endMs;
    const text = await paid(task, model, 'transcription', duration, audio, startMs, () =>
      d.transcribeSegment({
        modelId: model,
        agentId,
        audio,
        mime: 'mime' in clip && typeof clip.mime === 'string' ? clip.mime : 'audio/wav',
        signal,
      }),
    );
    if (text.trim()) parts.push('# ' + stamp(startMs) + ' – ' + stamp(endMs) + '\n' + text);
  }
  return parts.join('\n\n');
}
