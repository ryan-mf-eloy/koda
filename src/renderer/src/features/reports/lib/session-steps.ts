import type { SessionUsageRow } from '@/domain';
import { seededRandom } from '@/design-system/mascots';

export type SessionStepKind = 'context' | 'plan' | 'tool' | 'edit' | 'test' | 'reply';

export interface SessionStep {
  id: string;
  kind: SessionStepKind;
  inputTokens: number;
  outputTokens: number;
  cachedTokens: number;
  durationSeconds: number;
  costUsd: number;
  /** The run stopped here. */
  failed?: boolean;
}

const FLOW: SessionStepKind[] = [
  'context',
  'plan',
  'tool',
  'edit',
  'tool',
  'test',
  'edit',
  'reply',
];
const WEIGHT: Record<SessionStepKind, number> = {
  context: 1.6,
  plan: 0.7,
  tool: 1,
  edit: 1.3,
  test: 0.9,
  reply: 0.5,
};

/**
 * Splits a session into the steps the drawer lists. Deterministic per session id, and the
 * steps add up exactly to the session's tokens, duration and cost.
 */
export function buildSessionSteps(session: SessionUsageRow): SessionStep[] {
  const random = seededRandom(session.id);
  const count = 4 + Math.floor(random() * 4);
  const kinds = FLOW.slice(0, count - 1).concat(session.status === 'running' ? 'tool' : 'reply');
  const weights = kinds.map((kind) => WEIGHT[kind] * (0.6 + random() * 0.8));
  const total = weights.reduce((sum, w) => sum + w, 0);

  let tokensLeft = session.tokens;
  let secondsLeft = session.durationSeconds;
  let costLeft = session.costUsd;
  return kinds.map((kind, i) => {
    const last = i === kinds.length - 1;
    const share = weights[i]! / total;
    const tokens = last ? tokensLeft : Math.round(session.tokens * share);
    const seconds = last ? secondsLeft : Math.round(session.durationSeconds * share);
    const cost = last ? costLeft : session.costUsd * share;
    tokensLeft -= tokens;
    secondsLeft -= seconds;
    costLeft -= cost;
    const cached = kind === 'context' ? 0.55 : 0.3;
    const output = kind === 'edit' || kind === 'reply' ? 0.32 : 0.1;
    const cachedTokens = Math.round(tokens * cached);
    const outputTokens = Math.round(tokens * output);
    return {
      id: `${session.id}-step-${i + 1}`,
      kind,
      inputTokens: tokens - cachedTokens - outputTokens,
      outputTokens,
      cachedTokens,
      durationSeconds: seconds,
      costUsd: Math.max(0, cost),
      failed: session.status === 'failed' && last ? true : undefined,
    };
  });
}
