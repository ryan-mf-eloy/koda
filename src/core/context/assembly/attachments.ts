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
  visible?: ReadonlySet<string>,
  pruned?: ReadonlySet<string>,
  toolImage?: ContextResources['toolImage'],
) {
  if (!attachments && !toolImage) return entries;
  const out: HistoryEntry[] = [];
  let imageSlots = 20;
  for (const e of [...entries].reverse()) {
    if (
      (visible && !visible.has(e.messageId)) ||
      e.status === 'deleted' ||
      e.status === 'superseded' ||
      e.branch !== 'current'
    ) {
      out.push(e);
      continue;
    }
    if (e.kind === 'assistant') {
      if (!toolImage || !profile.input.includes('image') || !imageSlots) {
        out.push(e);
        continue;
      }
      const toolCalls = [...e.toolCalls];
      for (let n = toolCalls.length - 1; n >= 0 && imageSlots > 0; n--) {
        const c = toolCalls[n]!;
        if (
          c.toolName !== 'read_file' ||
          c.status !== 'done' ||
          c.resolution ||
          pruned?.has(c.stepId)
        )
          continue;
        const data = await toolImage({
          stepId: c.stepId,
          runId: run.runId,
          sessionId: run.sessionId,
          modelId: run.modelId,
          ...(signal ? { signal } : {}),
        });
        if (!data) continue;
        toolCalls[n] = {
          ...c,
          image: {
            bytes: data.image,
            mediaType: data.mediaType,
            tokens: imageTokens(run.providerBrand, data.width, data.height),
          },
        };
        imageSlots--;
      }
      out.push({ ...e, toolCalls });
      continue;
    }
    if (!attachments) {
      out.push(e);
      continue;
    }
    const files = attachments.list(e.messageId);
    if (!files.length) {
      out.push(e);
      continue;
    }
    if (pruned && files.every((_f, n) => pruned.has(e.messageId + ':' + n))) {
      out.push({
        ...e,
        attachments: files.map((f) => ({
          name: f.name,
          tokens: 0,
          part: { type: 'text' as const, text: '' },
        })),
      });
      continue;
    }
    const parts = await attachments.parts(e.messageId, profile, signal, {
      runId: run.runId,
      modelId: run.modelId,
      principal: e.principal ?? run.initiatingPrincipal,
      reader: run.initiatingPrincipal,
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
  return out.reverse();
}
