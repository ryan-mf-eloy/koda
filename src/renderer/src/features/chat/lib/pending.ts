import type { Message, MessageBlock } from '@/domain';
import type { ApprovalCardView } from '@/services';

export type PendingBlock = Extract<MessageBlock, { type: 'decision' } | { type: 'form' }>;

/** An approval the card shows, with where it came from. */
export type PendingApproval = ApprovalCardView & {
  messageId: string | null;
  /** The screens' id of the asking agent (a fixture slug on the web). */
  agentId: string | null;
};

export interface PendingRequest {
  /** Stable key: the approval id, or message id + block index. */
  key: string;
  /** The message that holds the request (absent for an approval no block shows yet). */
  messageId?: string;
  blockIndex?: number;
  agentId?: string;
  block: PendingBlock;
  /** Set when the request is an approval: its expiry and the options it offers. */
  approval?: PendingApproval;
}

export function isPending(block: MessageBlock): block is PendingBlock {
  if (block.type === 'decision') return block.resolvedOptionId === undefined;
  if (block.type === 'form') return !block.submitted;
  return false;
}

/**
 * Unanswered decisions and unsubmitted forms, oldest first. The message whose text is streaming
 * right now (`streamingId`) is skipped: its blocks are not final.
 */
export function pendingRequests(messages: Message[], streamingId?: string): PendingRequest[] {
  const result: PendingRequest[] = [];
  for (const message of messages) {
    if (message.id === streamingId) continue;
    message.blocks.forEach((block, blockIndex) => {
      if (!isPending(block)) return;
      result.push({
        key: `${message.id}:${blockIndex}`,
        messageId: message.id,
        blockIndex,
        agentId: message.author.kind === 'agent' ? message.author.agentId : undefined,
        block,
      });
    });
  }
  return result;
}

/**
 * Joins the requests the transcript shows with the Core's pending approvals (L09 §5.8). A block
 * whose id is an approval is shown as that approval (`toBlock`: its expiry and options); one whose approval is no
 * longer pending is left out (it was answered or expired elsewhere); an approval without a block
 * yet becomes a request of its own, built by `toBlock`. `approvals` is undefined while unread:
 * every block then stays.
 */
export function withApprovals(
  requests: PendingRequest[],
  approvals: PendingApproval[] | undefined,
  toBlock: (approval: PendingApproval) => PendingBlock,
): PendingRequest[] {
  if (!approvals) return requests;
  const byId = new Map(approvals.map((approval) => [approval.id as string, approval]));
  const shown = new Set<string>();
  const result: PendingRequest[] = [];
  for (const request of requests) {
    const id = request.block.id;
    if (!id.startsWith('apr_')) {
      result.push(request);
      continue;
    }
    const approval = byId.get(id);
    if (!approval) continue;
    shown.add(id);
    // The Core projects the transcript block with message keys (L09 §5.8.2): the card shows the
    // approval itself, translated. Always allow is shown only when the approval offers it (never
    // for spend or tainted egress).
    const built = toBlock(approval);
    result.push({
      ...request,
      approval,
      block:
        built.type === 'decision' && !approval.alwaysOffered
          ? { ...built, options: built.options.filter((option) => option.id !== 'always-allow') }
          : built,
    });
  }
  for (const approval of approvals) {
    if (shown.has(approval.id)) continue;
    result.push({
      key: approval.id,
      ...(approval.messageId ? { messageId: approval.messageId } : {}),
      ...(approval.agentId ? { agentId: approval.agentId } : {}),
      block: toBlock(approval),
      approval,
    });
  }
  return result;
}
