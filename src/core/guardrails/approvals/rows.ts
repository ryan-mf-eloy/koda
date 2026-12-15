import * as z from 'zod';
import {
  ApprovalAnswerSchema,
  ApprovalDetailSchema,
  ApprovalKindSchema,
  ApprovalSchema,
  type Approval,
  type ApprovalDetails,
  type ApprovalKind,
} from '@koda/contracts/entities/approval';
import { ReasonCodeSchema, RuleFieldsSchema } from '@koda/contracts/entities/guardrails';
import { ToolClassSchema } from '@koda/contracts/entities/tool';
import { toIso } from '../../kernel';

/**
 * The `approvals` row (L09 §2.2) and its `ApprovalView` (§3.1). `details` is stored as the JSON
 * array of card rows the table names; the two card flags travel as rows with the reserved label
 * keys below and are lifted back into `external` / `global` when read.
 */

export const APPROVAL_COLUMNS = `id, kind, answerable_by, blocking, run_id, session_id,
  conversation_id, message_id, step_id, agent_id, tool_name, classes, reason_codes, target,
  details, options, always_offered, proposed_rule, unattended, state, requested_at, expires_at,
  answered_at, answered_by, answer, resolution_reason, rule_id`;

export interface ApprovalRow {
  id: string;
  kind: string;
  answerable_by: string;
  blocking: number;
  run_id: string | null;
  session_id: string | null;
  conversation_id: string | null;
  message_id: string | null;
  step_id: string | null;
  agent_id: string | null;
  tool_name: string | null;
  classes: string;
  reason_codes: string;
  target: string | null;
  details: string;
  options: string;
  always_offered: number;
  proposed_rule: string | null;
  unattended: number;
  state: string;
  requested_at: number;
  expires_at: number | null;
  answered_at: number | null;
  answered_by: string | null;
  answer: string | null;
  resolution_reason: string | null;
  rule_id: string | null;
}

export const FLAG_EXTERNAL = 'approval.flag.external';
export const FLAG_GLOBAL = 'approval.flag.global';

/** Card rows plus flags as the stored JSON array. */
export function detailsToJson(details: ApprovalDetails): string {
  const rows = [...details.rows];
  if (details.external) rows.push({ labelKey: FLAG_EXTERNAL, value: 'true' });
  if (details.global) rows.push({ labelKey: FLAG_GLOBAL, value: 'true' });
  return JSON.stringify(rows);
}

const StoredDetails = z.array(ApprovalDetailSchema);

function detailsFromJson(text: string): ApprovalDetails {
  const rows = StoredDetails.parse(JSON.parse(text));
  return {
    rows: rows.filter((r) => r.labelKey !== FLAG_EXTERNAL && r.labelKey !== FLAG_GLOBAL),
    external: rows.some((r) => r.labelKey === FLAG_EXTERNAL),
    global: rows.some((r) => r.labelKey === FLAG_GLOBAL),
  };
}

const json = <T extends z.ZodType>(schema: T, text: string): z.infer<T> =>
  schema.parse(JSON.parse(text));

/** The row as the contract's `ApprovalView`; a row the contract rejects is a Core bug. */
export function toApproval(row: ApprovalRow): Approval {
  return ApprovalSchema.parse({
    id: row.id,
    kind: row.kind,
    state: row.state,
    answerableBy: row.answerable_by,
    blocking: row.blocking === 1,
    runId: row.run_id,
    sessionId: row.session_id,
    conversationId: row.conversation_id,
    messageId: row.message_id,
    stepId: row.step_id,
    agentId: row.agent_id,
    toolName: row.tool_name,
    classes: json(z.array(ToolClassSchema), row.classes),
    reasonCodes: json(z.array(ReasonCodeSchema), row.reason_codes),
    target: row.target,
    details: detailsFromJson(row.details),
    options: json(z.array(ApprovalAnswerSchema), row.options),
    alwaysOffered: row.always_offered === 1,
    proposedRule: row.proposed_rule === null ? null : json(RuleFieldsSchema, row.proposed_rule),
    unattended: row.unattended === 1,
    requestedAt: toIso(row.requested_at),
    expiresAt: row.expires_at === null ? null : toIso(row.expires_at),
    answeredAt: row.answered_at === null ? null : toIso(row.answered_at),
    answeredBy: row.answered_by,
    answer: row.answer,
    resolutionReason: row.resolution_reason,
    ruleId: row.rule_id,
  });
}

/** The row's kind, checked against the contract enum. */
export function kindOf(row: Pick<ApprovalRow, 'kind'>): ApprovalKind {
  return ApprovalKindSchema.parse(row.kind);
}
