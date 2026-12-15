import { useEffect, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import type { Message } from '@/domain';
import { legacyEntityId, toApprovalCard, useQuery } from '@/services';
import { translateMessage } from '@/shared/i18n/translate-message';
import { rememberApprovals } from '@/shared/lib/approval-facts';
import { dropHeldAnswer, forgetSentAnswer, useAnswerEntries } from '@/shared/lib/deferred-answers';
import {
  approvalBlock,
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
  // Only once the conversation's session is known: before, the query would list every pending
  // approval of every conversation, and a held answer would be dropped when the filter narrows.
  const approvals = useQuery(
    'approvals.list',
    { state: 'pending', ...(sessionId ? { sessionId } : {}) },
    { enabled: sessionId !== undefined },
  );
  // `guardrails.state` names the sandbox: a command asked without one says so on its card.
  const guardrails = useQuery('guardrails.state', {});
  const unsandboxed = guardrails.data?.sandbox.some(
    (row) =>
      row.target === 'local' && (row.status === 'unsandboxed' || row.status === 'unavailable'),
  );

  // What answers made elsewhere need to know: when each approval expires, which options it offers.
  useEffect(() => {
    if (approvals.data) rememberApprovals(approvals.data.items);
  }, [approvals.data]);

  // An approval that expired or was answered elsewhere while our answer waited for the undo
  // window: forget the answer and tell the person (never answer a closed request). A sent answer
  // whose approval is no longer pending has done its part: forget it too.
  const held = useAnswerEntries();
  useEffect(() => {
    if (!approvals.data || approvals.refetching) return;
    const open = new Set<string>(approvals.data.items.map((approval) => approval.id));
    for (const [key, entry] of Object.entries(held)) {
      if (!key.startsWith('apr_') || open.has(key)) continue;
      if (entry.phase === 'held') dropHeldAnswer(key);
      else if (entry.phase === 'sent') forgetSentAnswer(key);
    }
  }, [approvals.data, approvals.refetching, held]);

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
    const toBlock = (card: PendingApproval): PendingBlock =>
      approvalBlock(card, (key, params) => t(key, params ?? {}));
    return withApprovals(pendingRequests(messages, streamingId), cards, toBlock);
  }, [approvals.data, messages, streamingId, t, unsandboxed]);
}
