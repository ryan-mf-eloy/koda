import type { Approval, ApprovalAnswer } from '@koda/contracts/entities/approval';
import type { RunView } from '@koda/contracts/entities/session';
import type { DecisionExplain } from '@koda/contracts/entities/guardrails';
import type { MockPolicy } from '../policy';
import { fail, type MockKernel } from '../kernel';

/** What a scripted tool call asks about. */
export interface ApprovalRequest {
  run: RunView;
  decision: DecisionExplain;
  classes: Approval['classes'];
  messageId: Approval['messageId'];
  stepId: NonNullable<Approval['stepId']>;
  toolName: string;
  target: string | null;
}

/**
 * Approvals of the mock Core (L09 §4, §5.8 at M3): one per asking tool call of a scripted run.
 * Answers are idempotent per `(approvalId, answer)`; a different second answer is
 * `approval.already_resolved` (L09 AC 15). Approvals publish under `guardrails` (Q18).
 */
export class MockApprovals {
  private readonly rows = new Map<string, Approval>();

  constructor(
    private readonly kernel: MockKernel,
    private readonly policy: MockPolicy,
  ) {}

  /** Approvals publish under `guardrails` (Q18); the needs-you rows they feed under `inbox`. */
  private changed(): void {
    this.kernel.change('guardrails', null);
    this.kernel.change('inbox', null);
  }

  list(): Approval[] {
    return [...this.rows.values()];
  }

  get(id: string): Approval {
    const row = this.rows.get(id);
    if (!row) fail('approval.not_found', id);
    return row;
  }

  pendingFor(runId: string): Approval | undefined {
    return this.list().find((row) => row.runId === runId && row.state === 'pending');
  }

  create(request: ApprovalRequest): Approval {
    const { run } = request;
    const { classes } = request;
    const always = request.decision.alwaysOffered && !classes.includes('spend');
    const approval: Approval = {
      id: this.kernel.newId('apr'),
      kind: 'tool',
      state: 'pending',
      answerableBy: 'any',
      blocking: true,
      runId: run.id,
      sessionId: run.sessionId,
      conversationId: run.conversationId,
      messageId: request.messageId,
      stepId: request.stepId,
      agentId: run.agentId,
      toolName: request.toolName,
      classes,
      reasonCodes: request.decision.reasons,
      target: request.target,
      details: {
        rows: request.target
          ? [{ labelKey: 'approvals.detail.target', value: request.target }]
          : [],
        external: false,
        global: false,
      },
      options: always ? ['allow-once', 'always-allow', 'deny'] : ['allow-once', 'deny'],
      alwaysOffered: always,
      proposedRule: request.decision.proposedRule ?? null,
      unattended: false,
      requestedAt: this.kernel.iso(),
      expiresAt: new Date(
        this.kernel.now() + this.policy.limits.attendedMinutes * 60_000,
      ).toISOString(),
      answeredAt: null,
      answeredBy: null,
      answer: null,
      resolutionReason: null,
      ruleId: null,
    };
    this.rows.set(approval.id, approval);
    this.changed();
    return approval;
  }

  /**
   * Records an answer. Returns `changed: false` for a repeat of the same answer; a different
   * answer to a resolved approval fails `approval.already_resolved`.
   */
  answer(
    id: string,
    answer: ApprovalAnswer,
    save: (proposal: NonNullable<Approval['proposedRule']>) => Approval['ruleId'],
  ): { approval: Approval; changed: boolean } {
    const row = this.get(id);
    if (row.state === 'answered' && row.answer === answer) return { approval: row, changed: false };
    if (row.state !== 'pending') fail('approval.already_resolved', id);
    if (!row.options.includes(answer)) fail('approval.invalid_answer', answer);
    const next: Approval = {
      ...row,
      state: 'answered',
      answer,
      ruleId: answer === 'always-allow' && row.proposedRule ? save(row.proposedRule) : null,
      answeredAt: this.kernel.iso(),
      answeredBy: 'local-desktop' as Approval['answeredBy'],
      resolutionReason: 'answered',
    };
    this.rows.set(id, next);
    this.changed();
    return { approval: next, changed: true };
  }

  /** A stopped run takes its pending approvals with it (`run_stopped`). */
  cancelFor(runId: string): void {
    let changed = false;
    for (const row of this.rows.values()) {
      if (row.runId !== runId || row.state !== 'pending') continue;
      this.rows.set(row.id, { ...row, state: 'cancelled', resolutionReason: 'run_stopped' });
      changed = true;
    }
    if (changed) this.changed();
  }
}
