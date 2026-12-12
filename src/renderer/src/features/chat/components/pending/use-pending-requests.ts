import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import type { Message } from '@/domain';
import { legacyEntityId, toApprovalCard, useQuery } from '@/services';
import { translateMessage } from '@/shared/i18n/translate-message';
import {
  pendingRequests,
  useChatStore,
  withApprovals,
  type PendingApproval,
  type PendingBlock,
  type PendingRequest,
} from '../model';
import { useChat } from '../chat-context';

const EMPTY: Message[] = [];

/**
 * What waits for the person in this conversation (L06 §5.11.1, L09 §5.8): the decisions and forms
 * of the transcript joined with the Core's pending approvals of the conversation's session. An
 * approval the transcript does not show yet is built into a decision here, so a request is never
 * hidden because its block is late.
 */
export function usePendingRequests(): PendingRequest[] {
  const { t } = useTranslation('chat');
  const { conversation } = useChat();
  const id = conversation.id;
  const messages = useChatStore((state) => state.chats[id]?.messages ?? EMPTY);
  const streamingId = useChatStore((state) => state.chats[id]?.streamingId);
  const sessionId = useChatStore((state) => state.chats[id]?.transcript.cursor?.sessionId);
  const approvals = useQuery('approvals.list', {
    state: 'pending',
    ...(sessionId ? { sessionId } : {}),
  });
  // `guardrails.state` names the sandbox: a command asked without one says so on its card.
  const guardrails = useQuery('guardrails.state', {});
  const unsandboxed = guardrails.data?.sandbox.some(
    (row) =>
      row.target === 'local' && (row.status === 'unsandboxed' || row.status === 'unavailable'),
  );

  return useMemo(() => {
    const cards = approvals.data?.items.map((approval): PendingApproval => {
      const card = toApprovalCard(approval, translateMessage);
      const noSandbox = unsandboxed && approval.classes.includes('execute');
      return {
        ...card,
        details: noSandbox
          ? [
              ...card.details,
              {
                label: t('pending.noSandbox'),
                value: translateMessage({ key: 'guardrails.unsandboxed.ack' }),
              },
            ]
          : card.details,
        messageId: approval.messageId,
        agentId: approval.agentId ? legacyEntityId(approval.agentId) : null,
      };
    });
    const toBlock = (card: PendingApproval): PendingBlock => ({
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
    });
    return withApprovals(pendingRequests(messages, streamingId), cards, toBlock);
  }, [approvals.data, messages, streamingId, t, unsandboxed]);
}
