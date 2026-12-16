import { PausedEstimateSchema, type PausedEstimate } from '@koda/contracts/entities/memory';
import { Sha256Schema } from '@koda/contracts/entities/uploads';
import type { WriteTx } from '../db';
import { digest } from './digest';
import { KodaError } from '../kernel';
import type { KnowledgeDeps } from './ports';

const prefix = (id: string) => 'knowledge-consent:' + id + ':';
const decision = (id: string) => prefix(id) + 'decision';
const offer = (id: string) => prefix(id) + 'offer';
const grant = (id: string, estimateId: string) => prefix(id) + estimateId;
const embeddingGrant = (id: string) => prefix(id) + 'embedding';

function decisionId(d: KnowledgeDeps, id: string) {
  return Sha256Schema.safeParse(d.meta.get(decision(id))).data;
}

function issueDecision(d: KnowledgeDeps, tx: WriteTx, id: string) {
  d.meta.set(tx, decision(id), digest(id + ':' + d.ids.ulid()));
}

export function recoverDecisions(d: KnowledgeDeps) {
  // Detached copies and older profiles have no local decision to echo.
  const paused = d.db.conn
    .prepare("SELECT id FROM knowledge_items WHERE status='paused'")
    .pluck()
    .all() as string[];
  for (const id of paused) if (!decisionId(d, id)) d.db.write((tx) => issueDecision(d, tx, id));
}

function storedOffer(d: KnowledgeDeps, id: string) {
  const result = PausedEstimateSchema.safeParse(d.meta.get(offer(id)));
  return result.success ? result.data : undefined;
}

export function quote(d: KnowledgeDeps, id: string) {
  // The private work fingerprint can repeat. The public decision must never repeat.
  return { ...storedOffer(d, id), estimateId: decisionId(d, id) };
}

export function rememberPause(
  d: KnowledgeDeps,
  tx: WriteTx,
  id: string,
  estimate: PausedEstimate,
  remainder?: string,
) {
  issueDecision(d, tx, id);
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

export function acceptQuote(
  d: KnowledgeDeps,
  tx: WriteTx,
  id: string,
  estimateId: string | undefined,
  held: boolean,
) {
  if (!estimateId || decisionId(d, id) !== estimateId) throw new KodaError('knowledge.not_paused');
  const current = storedOffer(d, id);
  if (held && current?.purpose === 'embedding') throw new KodaError('vault.locked');
  const fingerprint = current?.estimateId;
  if (fingerprint && current?.reason === 'confirm') {
    if (current.purpose === 'embedding') d.meta.set(tx, embeddingGrant(id), fingerprint);
    if (current.purpose === 'ocr') d.meta.set(tx, grant(id, fingerprint), true);
  }
  tx.conn.prepare('DELETE FROM kernel_meta WHERE key IN (?,?)').run(offer(id), decision(id));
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
