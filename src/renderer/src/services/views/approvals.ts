import type { Approval, ApprovalAnswer } from '@koda/contracts/entities/approval';
import type { Translate } from './agents';

/** What the pending-request card shows for one approval (L09 §5.8, L30 §5.3). */
export interface ApprovalCardView {
  id: Approval['id'];
  kind: Approval['kind'];
  skillId?: Approval['skillId'];
  toolName: string | null;
  target: string | null;
  /** Why it asks, one line per reason code (`guardrails.reason.*`). */
  reasons: string[];
  details: { label: string; value: string }[];
  options: ApprovalAnswer[];
  /** Always allow is shown only when offered (L09 §5.8; never for spend or tainted egress). */
  alwaysOffered: boolean;
  expiresAt: string | null;
  pending: boolean;
  answer: ApprovalAnswer | null;
  /** The host whose question it is. "Always allow" counts only for that run (L24b §5.18). */
  hostId?: Approval['hostId'];
}

/** `guardrails.reason.<code>` for a reason code (`flag_*` and `mode_*` included). */
export function reasonKey(code: string): string {
  return `guardrails.reason.${code}`;
}

export function toApprovalCard(approval: Approval, translate: Translate): ApprovalCardView {
  return {
    id: approval.id,
    kind: approval.kind,
    ...(approval.kind === 'skill.write' && approval.state === 'pending' && approval.skillId
      ? { skillId: approval.skillId }
      : {}),
    toolName: approval.toolName,
    target: approval.target,
    reasons: approval.reasonCodes
      .map((code) => translate({ key: reasonKey(code) }))
      .filter((line) => line.length > 0),
    details: [
      ...approval.details.rows.map((row) => ({
        label: translate({ key: row.labelKey }) || row.labelKey,
        value: row.value,
      })),
      ...(approval.details.warning === 'memory.pin_limit'
        ? [
            {
              label: translate({ key: 'approval.memory.result' }),
              value: translate({ key: 'approval.memory.pinLimit' }),
            },
          ]
        : []),
    ],
    options: approval.alwaysOffered
      ? approval.options
      : approval.options.filter((option) => option !== 'always-allow'),
    alwaysOffered: approval.alwaysOffered,
    expiresAt: approval.expiresAt,
    pending: approval.state === 'pending',
    answer: approval.answer,
    ...(approval.hostId ? { hostId: approval.hostId } : {}),
  };
}
