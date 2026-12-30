import type { MessageBlockEntity } from '@koda/contracts/entities/message-blocks';
import type { MirroredEvent } from '@koda/contracts/link/hostlink-runs';
import type { WriteTx } from '../../db';
import { isKodaError } from '../../kernel';
import type { EngineCtx } from '../runs/context';
import { requireRun } from '../runs/rows';
import type { MirrorPage } from './ports';
import { Refused } from './refused';

/** The cards of files in a log. The log has their ids, and the rest travels beside it (R4909). */

type Card = Extract<MessageBlockEntity, { type: 'artifact' }>;

/** Of a whole message, or of the block that the event changes. */
export function cardsOf(payload: Readonly<Record<string, unknown>>): Card[] {
  const { blocks, block } = payload as {
    blocks?: readonly MessageBlockEntity[];
    block?: MessageBlockEntity;
  };
  return [...(blocks ?? []), ...(block ? [block] : [])].filter((one) => one.type === 'artifact');
}

/** Takes the files that the event shows. What a host adds beside them belongs to no card. */
export function keepShown(
  ctx: Pick<EngineCtx, 'mirrorArtifacts'>,
  tx: WriteTx,
  { hostId, sessionId }: MirrorPage,
  conversationId: string,
  { artifacts, payload, runId }: MirroredEvent,
): void {
  if (!artifacts?.length || !runId) return;
  const cards = new Set<string>(cardsOf(payload).map((card) => card.artifactId));
  const { agent_id: agentId } = requireRun(tx, runId);
  const from = { hostId, sessionId, conversationId, agentId, runId };
  try {
    const files = artifacts.filter(({ id }) => cards.has(id));
    ctx.mirrorArtifacts?.keep(tx, from, files);
  } catch (error) {
    if (!isKodaError(error)) throw error;
    throw new Refused('invalid_page', `a file: ${error.code}`);
  }
}
