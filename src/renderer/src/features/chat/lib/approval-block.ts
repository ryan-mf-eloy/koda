import type { MessageBlock } from '@/domain';
import type { PendingApproval } from './pending';

type DecisionBlock = Extract<MessageBlock, { type: 'decision' }>;
type Translate = (key: string, params?: Record<string, unknown>) => string;

/**
 * The decision an approval stands for, in the person's language: the title names the tool, the
 * options are the approval's (Always allow only when offered). Built for the pending card and for
 * an approval whose transcript block is not there yet (L09 §5.8).
 */
export function approvalBlock(
  card: PendingApproval,
  t: Translate,
  hostName: (id: string) => string,
): DecisionBlock {
  // What the approval is about comes first in the line under the title (the pending card is
  // compact: it shows no detail rows): the host of a network request, the target of a tool call.
  // A target the Core already lists among its rows is not repeated.
  const shown = card.details.some((row) => row.value === card.target);
  const target =
    card.target && !shown
      ? t(card.kind === 'egress' ? 'pending.target.egress' : 'pending.target.default', {
          target: card.target,
        })
      : undefined;
  // Whose question it is. A row that this Core wrote says it already.
  const host = card.hostId && hostName(card.hostId);
  const lines = [
    ...(host && !card.details.some((row) => row.value === host)
      ? [t('pending.onHost', { host })]
      : []),
    ...(target ? [target] : []),
    ...card.reasons,
  ];
  return {
    type: 'decision',
    id: card.id,
    expiresAt: card.expiresAt,
    title: t(`pending.approval.${card.about ?? card.kind}`, { tool: card.toolName ?? '' }),
    ...(lines.length > 0 ? { description: lines.join(' ') } : {}),
    details: card.details,
    options: card.options.map((answer) => ({
      id: answer,
      label:
        answer === 'always-allow' && card.hostId
          ? t('pending.option.always-allow-host', { host: hostName(card.hostId) })
          : t(`pending.option.${answer}`),
      ...(answer === 'deny' || answer === 'stop' ? { tone: 'danger' as const } : {}),
      ...(answer === 'allow-once' || answer === 'continue' || answer === 'happened'
        ? { recommended: true }
        : {}),
    })),
  };
}
