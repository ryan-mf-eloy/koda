import type { Approval } from '@koda/contracts/entities/approval';
import type { RunView, StepView } from '@koda/contracts/entities/session';
import type { SessionEventType } from '@koda/contracts/entities/session-events';
import type { KeyText } from '@koda/contracts/text';
import { explain, recordDecision } from '../decisions';
import type { MessageDraft } from './draft';
import { toolActivity, toolTarget, type PlaybackAction } from './playback';
import { question } from './questions';
import type { MockRuns, RunSimDeps } from './runs';
import type { ConversationLog } from './sessions';

type ToolAction = Extract<PlaybackAction, { kind: 'tool' }>;
export type Advance = 'wait' | 'next' | 'skip-finish';

interface Context {
  deps: RunSimDeps;
  runs: MockRuns;
  log: ConversationLog;
  runId: RunView['id'];
  draft: MessageDraft;
  event(type: SessionEventType, payload: object): void;
  live(mood: 'waiting' | 'working', activity: KeyText): void;
}

/** One tool step. Approval gates execution, an agent question waits for input after it starts. */
export class ToolPlayback {
  private approval: Approval | undefined;
  private closed = false;

  constructor(
    private readonly ctx: Context,
    private readonly action: ToolAction,
    private readonly step: StepView,
  ) {}

  get waiting(): boolean {
    return this.approval !== undefined;
  }

  request(): Advance {
    const { deps, runs, log, runId, draft, event, live } = this.ctx;
    const { state } = deps;
    const { action, step } = this;
    const run = deps.sessions.run(runId).run;
    const decision = explain(state, { ...action, agentId: run.agentId }, runs.killSwitch);
    const ids = { stepId: step.id, runId };
    const classes = state.tools.classes(action.name);
    event('tool.requested', { ...ids, toolName: action.name, classes });
    if (decision.decision !== 'ask') {
      recordDecision(state, run, step, action, decision, null);
      event('tool.decided', { ...ids, decision: decision.decision, reasonCodes: decision.reasons });
      return decision.decision === 'deny' ? this.deny() : this.start();
    }
    const approval = deps.approvals.create({
      run,
      decision,
      classes,
      messageId: draft.id ?? null,
      stepId: step.id,
      toolName: action.name,
      target: toolTarget(action.args) ?? null,
    });
    recordDecision(state, run, step, action, decision, approval.id);
    this.approval = approval;
    event('tool.decided', {
      ...ids,
      decision: 'ask',
      reasonCodes: approval.reasonCodes,
      approvalId: approval.id,
    });
    event('approval.requested', { approvalId: approval.id, runId });
    this.update('awaiting_approval');
    runs.transition(log, run, 'waiting_approval');
    live('waiting', {
      key: 'agent.activity.waiting',
      params: { title: approval.target ?? action.name },
    });
    return 'wait';
  }

  answer(approval: Approval): boolean {
    if (this.approval?.id !== approval.id) return false;
    this.approval = approval;
    return true;
  }

  resume(): Advance {
    const { deps, runs, log, runId, event } = this.ctx;
    const approval = this.approval;
    if (!approval?.answer) return 'wait';
    this.approval = undefined;
    event('approval.resolved', { approvalId: approval.id });
    runs.transition(log, deps.sessions.run(runId).run, 'running');
    if (approval.answer !== 'deny') return this.start();
    event('tool.denied', { stepId: this.step.id, runId, reasonCodes: ['mode_ask'] });
    return this.deny();
  }

  private deny(): Advance {
    this.update('denied');
    this.ctx.draft.setRow('failed');
    return 'skip-finish';
  }

  private fail(errorCode: string): Advance {
    this.update('failed', errorCode);
    this.ctx.event('tool.failed', { stepId: this.step.id, runId: this.ctx.runId, errorCode });
    this.ctx.draft.setRow('failed');
    return 'skip-finish';
  }

  private start(): Advance {
    const { deps, runs, log, runId, draft, event, live } = this.ctx;
    const { action, step } = this;
    this.update('running');
    const activity = toolActivity(action.name, action.args);
    event('tool.started', {
      stepId: step.id,
      runId,
      idempotencyKey: step.id,
      activityKey: activity.key,
    });
    live('working', activity);
    const card = question(deps.kernel, action.name, action.args);
    if (card) {
      if ('errorCode' in card) return this.fail(card.errorCode);
      draft.ask(card);
      runs.transition(log, deps.sessions.run(runId).run, 'waiting_input');
      live('waiting', { key: 'agent.activity.waiting', params: { title: card.title } });
    }
    const command = action.args.command;
    if (action.name === 'shell' && typeof command === 'string') {
      const text = deps.state.tools.shell(
        step.id,
        command,
        action.args.background === true,
        action.args.timeout_ms,
      );
      if (text === undefined) return this.fail('tool.invalid_input');
      deps.sessions.publish(log, {
        kind: 'tool.output',
        sessionId: log.sessionId,
        runId,
        stepId: step.id,
        offset: 0,
        text,
      });
    }
    return 'next';
  }

  finish(): void {
    const { deps, draft, runId, event } = this.ctx;
    this.update('done');
    event('tool.finished', {
      stepId: this.step.id,
      runId,
      resultBytes: deps.state.tools.call(this.step.id).resultBytes ?? 0,
      truncated: false,
    });
    draft.setRow('done');
  }

  cancel(): void {
    if (!this.closed) this.update('cancelled');
  }

  private update(status: StepView['status'], errorCode: string | null = null): void {
    const { deps, runs, log, runId } = this.ctx;
    this.closed = status !== 'running' && status !== 'awaiting_approval';
    const step = {
      ...this.step,
      status,
      errorCode,
      endedAt: this.closed ? deps.kernel.iso() : null,
    };
    deps.state.tools.update(step);
    runs.putStep(log, runId, step);
  }
}
