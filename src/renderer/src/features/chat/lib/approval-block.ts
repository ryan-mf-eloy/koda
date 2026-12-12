import type { MessageBlock } from '@/domain';
import type { PendingApproval } from './pending';

type DecisionBlock = Extract<MessageBlock, { type: 'decision' }>;
type Translate = (key: string, params?: Record<string, unknown>) => string;

/**
 * The decision an approval stands for, in the person's language: the title names the tool, the
 * options are the approval's (Always allow only when offered). Built for the pending card and for
 * an approval whose transcript block is not there yet (L09 §5.8).
 */
export function approvalBlock(card: PendingApproval, t: Translate): DecisionBlock {
  return {
    type: 'decision',
    id: card.id,
    title: t(`pending.approval.${card.kind}`, { tool: card.toolName ?? '' }),
    ...(card.reasons.length > 0 ? { description: card.reasons.join(' ') } : {}),
    details: card.details,
    options: card.options.map((answer) => ({
      id: answer,
      label: t(`pending.option.${answer}`),
      ...(answer === 'deny' || answer === 'stop' ? { tone: 'danger' as const } : {}),
      ...(answer === 'allow-once' || answer === 'continue' || answer === 'happened'
        ? { recommended: true }
        : {}),
    })),
  };
}
