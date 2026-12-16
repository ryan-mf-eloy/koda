import type { ModelProfile } from '@koda/contracts/entities/model';
import type { ContextRun, HistoryEntry } from '../ports';
import type { ContextResources } from './resources';
import { o200kCount } from '../tokens/tokenizer';

export function imageTokens(brand: string, width: number, height: number) {
  const ratio = Math.min(1, 2048 / Math.max(1, width, height));
  const w = Math.max(1, Math.round(width * ratio)),
    h = Math.max(1, Math.round(height * ratio));
  const tiles = Math.ceil(w / 512) * Math.ceil(h / 512);
  if (brand === 'openai') return 85 + 170 * tiles;
  if (brand === 'google') return 258 * tiles;
  return Math.ceil((w * h) / 750);
}
export async function withFiles(
  attachments: ContextResources['attachments'],
  entries: readonly HistoryEntry[],
  run: ContextRun,
  profile: ModelProfile,
  signal?: AbortSignal,
) {
  if (!attachments) return entries;
  const out: HistoryEntry[] = [];
  let imageSlots = 20;
  for (const e of entries) {
    if (
      e.kind !== 'user' ||
      e.status === 'deleted' ||
      e.status === 'superseded' ||
      e.branch !== 'current'
    ) {
      out.push(e);
      continue;
    }
    const files = attachments.list(e.messageId);
    if (!files.length) {
      out.push(e);
      continue;
    }
    const parts = await attachments.parts(e.messageId, profile, signal, {
      runId: run.runId,
      modelId: run.modelId,
      imageSlots,
    });
    out.push({
      ...e,
      attachments: parts.map((part, n) => {
        const file = files[n];
        const name = file?.name ?? 'attachment';
        if (part.type === 'image') imageSlots--;
        const tokens =
          part.type === 'text'
            ? o200kCount(part.text)
            : part.type === 'image'
              ? imageTokens(run.providerBrand, file?.width ?? 2048, file?.height ?? 2048)
              : file?.mime === 'application/pdf'
                ? (file.pageCount ?? 1) * 1500
                : 0;
        return { part, name, tokens };
      }),
    });
  }
  return out;
}
