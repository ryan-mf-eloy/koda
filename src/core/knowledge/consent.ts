import { PausedEstimateSchema, type PausedEstimate } from '@koda/contracts/entities/memory';
import type { WriteTx } from '../db';
import { KodaError } from '../kernel';
import type { KnowledgeDeps } from './ports';

const prefix = (id: string) => 'knowledge-consent:' + id + ':';
const offer = (id: string) => prefix(id) + 'offer';
const grant = (id: string, estimateId: string) => prefix(id) + estimateId;
const embeddingGrant = (id: string) => prefix(id) + 'embedding';

export function quote(d: KnowledgeDeps, id: string) {
  const result = PausedEstimateSchema.safeParse(d.meta.get(offer(id)));
  return result.success ? result.data : undefined;
}

export function rememberPause(
  d: KnowledgeDeps,
  tx: WriteTx,
  id: string,
  estimate: PausedEstimate,
  remainder?: string,
) {
  const { reason, tokens, costMicro, modelId, purpose, estimateId } = estimate;
  d.meta.set(tx, offer(id), {
    reason,
    tokens,
    costMicro,
    ...(modelId ? { modelId } : {}),
    ...(purpose ? { purpose } : {}),
    ...(estimateId ? { estimateId } : {}),
    ...(estimate.pages !== undefined ? { pages: estimate.pages } : {}),
    ...(estimate.durationMs !== undefined ? { durationMs: estimate.durationMs } : {}),
  });
  // Only an already approved embedding plan can yield an approved remainder.
  if (estimate.purpose === 'embedding') d.meta.set(tx, embeddingGrant(id), remainder ?? null);
}

export function acceptQuote(d: KnowledgeDeps, tx: WriteTx, id: string, estimateId?: string) {
  const current = quote(d, id);
  if (current?.estimateId !== estimateId) throw new KodaError('knowledge.not_paused');
  if (estimateId && current?.reason === 'confirm') {
    if (current.purpose === 'embedding') d.meta.set(tx, embeddingGrant(id), estimateId);
    else d.meta.set(tx, grant(id, estimateId), true);
  }
  tx.conn.prepare('DELETE FROM kernel_meta WHERE key=?').run(offer(id));
}

export function approvedEmbedding(d: KnowledgeDeps, id: string, estimateId: string) {
  return d.meta.get(embeddingGrant(id)) === estimateId;
}

export function approvedScan(d: KnowledgeDeps, id: string, estimateId: string) {
  return d.meta.get(grant(id, estimateId)) === true;
}

export function clearConsent(conn: WriteTx['conn'], id: string) {
  conn.prepare('DELETE FROM kernel_meta WHERE key GLOB ?').run(prefix(id) + '*');
}
