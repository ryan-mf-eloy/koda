import type { Approval } from '@koda/contracts/entities/approval';
import { KodaError } from '@koda/contracts/errors';
import type { RunView, StepView } from '@koda/contracts/entities/session';
import type { KeyText } from '@koda/contracts/text';
import { MessageDraft } from './draft';
import type { MockAgentLive } from './live';
import { SETTLE_MS, compile, toolActivity, toolTarget, type PlaybackAction } from './playback';
import { question, type Question } from './questions';
import type { SimReply } from './replies';
import type { MockRuns, RunSimDeps } from './runs';
import { explain, recordDecision } from '../decisions';
import type { ConversationLog } from './sessions';

type ToolAction = Extract<PlaybackAction, { kind: 'tool' }>;

/**
 * Plays one run's script (L30 §5.2): `run.state_changed` to running, the agent's message, block
 * snapshots, a text delta every `TOKEN_MS`, tool steps (asking ones wait for `approvals.answer`),
 * then `message.completed` and the run `completed`. Halting keeps its place, so pause, the kill
 * switch and an approval wait resume from the same action.
 */
export class RunPlayer {
  private readonly actions: PlaybackAction[];
  private cursor = 0;
  private timer: unknown;
  private halted = false;
  private readonly draft: MessageDraft;
  private stepOrd = 0;
  private modelStep: StepView | undefined;
  private toolStep: StepView | undefined;
  private waiting: Approval | undefined;
  private decision: Approval['answer'] = null;
  private readonly title: string;

  constructor(
    private readonly deps: RunSimDeps,
    private readonly runs: MockRuns,
    private readonly log: ConversationLog,
    readonly runId: string,
    private readonly reply: SimReply,
  ) {
    this.actions =
      deps.state.scripts?.actions(deps.state, log, deps.sessions.run(runId).run) ??
      compile(reply.script, reply.after);
    this.title = deps.state.conversation(log.conversationId).title || 'chat';
    this.draft = new MessageDraft(deps.sessions, log, (type, payload) => this.event(type, payload));
  }

  start(): void {
    this.live('thinking', { key: 'agent.activity.thinking', params: { conversation: this.title } });
    this.schedule();
  }

  /** Stops the clock where it is (pause, kill switch). */
  halt(): void {
    this.halted = true;
    if (this.timer !== undefined) this.deps.kernel.timers.clearTimeout(this.timer);
    this.timer = undefined;
  }

  /** Picks up after a halt: an answered approval is applied, else the next action is played. */
  proceed(): void {
    this.halted = false;
    if (this.draft.waitingForInput) return;
    const run = this.deps.sessions.run(this.runId).run;
    if (run.state === 'waiting_input') this.runs.transition(this.log, run, 'running');
    if (this.waiting) {
      if (this.decision) this.applyDecision();
      return;
    }
    this.schedule();
  }

  inputAnswered(index: number, block: Question): void {
    this.draft.answer(index, block);
    if (!this.halted) this.proceed();
  }

  /** An answer to this run's pending approval (`approvals.answer`). */
  answered(approval: Approval): void {
    if (!this.waiting || this.waiting.id !== approval.id) return;
    this.decision = approval.answer;
    const run = this.deps.sessions.run(this.runId).run;
    if (run.state === 'waiting_approval' && !this.halted) this.applyDecision();
  }

  /** `runs.stop`: the message ends `stopped`, the run `cancelled`, the agent rests. */
  stop(): void {
    this.halt();
    const at = this.deps.kernel.iso();
    this.draft.complete('stopped');
    this.closeStep(this.toolStep, 'cancelled');
    this.closeStep(this.modelStep, 'cancelled');
    const run = this.deps.sessions.run(this.runId).run;
    this.runs.transition(this.log, run, 'cancelled', {
      holdReason: null,
      endedAt: at,
      error: new KodaError('run.user_stopped').toJSON(),
    });
    this.live('idle', null, 0);
  }

  private schedule(): void {
    if (this.halted) return;
    const action = this.actions[this.cursor];
    if (!action) return;
    this.timer = this.deps.kernel.timers.setTimeout(() => {
      this.timer = undefined;
      if (this.halted) return;
      if (this.play(action) === 'wait') return;
      this.cursor += 1;
      this.schedule();
    }, action.ms);
  }

  private play(action: PlaybackAction): 'next' | 'wait' {
    switch (action.kind) {
      case 'script':
        this.actions.push(...action.play());
        return 'next';
      case 'credentials':
        if (action.rejected) this.closeStep(this.modelStep, 'failed', 'provider.auth_failed');
        this.cursor += 1;
        this.live('idle', null, 0);
        this.runs.credentials.hold(this.runId, action.credentialId, action.rejected);
        return 'wait';
      case 'failure':
        this.closeStep(this.modelStep, 'failed');
        this.draft.complete('failed');
        this.runs.transition(this.log, this.deps.sessions.run(this.runId).run, 'failed', {
          endedAt: this.deps.kernel.iso(),
          error: new KodaError(action.code).toJSON(),
        });
        this.deps.state.putConversation({
          ...this.deps.state.conversation(this.log.conversationId),
          queueState: 'paused_after_failure',
        });
        this.live('idle', null, 0);
        return 'wait';
      case 'think':
        this.draft.open(this.deps.sessions.run(this.runId).run);
        return 'next';
      case 'turn':
        this.closeStep(this.modelStep, 'done');
        this.modelStep = this.openStep('model', null);
        this.event('step.started', { stepId: this.modelStep.id, kind: 'model' });
        this.deps.usage.record(this.deps.sessions.run(this.runId).run.modelId, action.usage);
        this.deps.kernel.change('usage', null);
        return 'next';
      case 'tool':
        return this.requestTool(action);
      case 'tool-done':
        this.finishTool();
        return 'next';
      case 'text-open':
        this.draft.openText();
        this.live('speaking', {
          key: 'agent.activity.replying',
          params: { conversation: this.title },
        });
        return 'next';
      case 'token':
        this.draft.delta(action.text);
        return 'next';
      case 'text-close':
        this.draft.closeText();
        return 'next';
      case 'after':
        for (const block of action.blocks) this.draft.addBlock(block);
        return 'next';
      case 'finish':
        this.finish();
        return 'next';
    }
  }

  private requestTool(action: ToolAction): 'next' | 'wait' {
    this.draft.addCall(action.row);
    this.toolStep = this.openStep('tool', action.name);
    const ids = { stepId: this.toolStep.id, runId: this.runId };
    const { state, sessions } = this.deps;
    const run = sessions.run(this.runId).run;
    const decision = explain(state, { ...action, agentId: run.agentId }, this.runs.killSwitch);
    this.event('tool.requested', {
      ...ids,
      toolName: action.name,
      classes: state.tools.classes(action.name),
    });
    if (decision.decision !== 'ask') {
      recordDecision(state, run, this.toolStep, action, decision, null);
      this.event('tool.decided', {
        ...ids,
        decision: decision.decision,
        reasonCodes: decision.reasons,
      });
      if (decision.decision === 'deny') {
        this.closeStep(this.toolStep, 'denied');
        this.draft.setRow('failed');
        this.cursor++;
        return 'next';
      }
      return this.startTool(action);
    }
    const approval = this.deps.approvals.create({
      run,
      decision,
      classes: state.tools.classes(action.name),
      messageId: this.draft.id ?? null,
      stepId: this.toolStep.id,
      toolName: action.name,
      target: toolTarget(action.args) ?? null,
    });
    recordDecision(state, run, this.toolStep, action, decision, approval.id);
    this.waiting = approval;
    this.decision = null;
    this.event('tool.decided', {
      ...ids,
      decision: 'ask',
      reasonCodes: approval.reasonCodes,
      approvalId: approval.id,
    });
    this.event('approval.requested', { approvalId: approval.id, runId: this.runId });
    this.putStep({ ...this.toolStep, status: 'awaiting_approval' });
    this.runs.transition(this.log, run, 'waiting_approval');
    this.live('waiting', {
      key: 'agent.activity.waiting',
      params: { title: approval.target ?? action.name },
    });
    return 'wait';
  }

  private applyDecision(): void {
    const approval = this.waiting;
    const action = this.actions[this.cursor];
    if (!approval || action?.kind !== 'tool') return;
    this.waiting = undefined;
    this.event('approval.resolved', { approvalId: approval.id });
    const run = this.deps.sessions.run(this.runId).run;
    this.runs.transition(this.log, run, 'running');
    if (this.decision === 'deny') {
      if (this.toolStep) {
        this.event('tool.denied', {
          stepId: this.toolStep.id,
          runId: this.runId,
          reasonCodes: ['mode_ask'],
        });
        this.closeStep(this.toolStep, 'denied');
      }
      this.draft.setRow('failed');
      this.cursor += 2; // the call and its `tool-done`
    } else {
      if (this.startTool(action) === 'wait') return;
      this.cursor += 1;
    }
    this.decision = null;
    this.schedule();
  }

  private startTool(action: ToolAction): 'next' | 'wait' {
    if (!this.toolStep) return 'next';
    this.putStep({ ...this.toolStep, status: 'running' });
    const activity = toolActivity(action.name, action.args);
    this.event('tool.started', {
      stepId: this.toolStep.id,
      runId: this.runId,
      idempotencyKey: this.toolStep.id,
      activityKey: activity.key,
    });
    this.live('working', activity);
    const card = question(this.deps.kernel, action.name, action.args);
    if (card) {
      this.cursor += 1;
      if ('errorCode' in card) {
        this.closeStep(this.toolStep, 'failed', card.errorCode);
        this.event('tool.failed', {
          stepId: this.toolStep.id,
          runId: this.runId,
          errorCode: card.errorCode,
        });
        this.draft.setRow('failed');
        return 'next';
      }
      this.draft.ask(card);
      this.runs.transition(this.log, this.deps.sessions.run(this.runId).run, 'waiting_input');
      this.live('waiting', { key: 'agent.activity.waiting', params: { title: card.title } });
      return 'wait';
    }
    // L08 §3.4: a shell call's live output, ephemeral like a delta (the mock echoes the command).
    const command = action.args['command'];
    if (action.name === 'shell' && typeof command === 'string') {
      this.deps.sessions.publish(this.log, {
        kind: 'tool.output',
        sessionId: this.log.sessionId,
        runId: this.runId as RunView['id'],
        stepId: this.toolStep.id as `stp_${string}`,
        offset: 0,
        text: this.deps.state.tools.shell(
          this.toolStep.id,
          command,
          action.args.background === true,
        ),
      });
    }
    return 'next';
  }

  private finishTool(): void {
    if (!this.toolStep) return;
    this.closeStep(this.toolStep, 'done');
    this.event('tool.finished', {
      stepId: this.toolStep.id,
      runId: this.runId,
      resultBytes: this.deps.state.tools.call(this.toolStep.id).resultBytes ?? 0,
      truncated: false,
    });
    this.toolStep = undefined;
    this.draft.setRow('done');
  }

  private finish(): void {
    this.draft.markWorkDone();
    this.closeStep(this.modelStep, 'done');
    this.draft.complete('complete');
    const run = this.deps.sessions.run(this.runId).run;
    this.runs.transition(this.log, run, 'completed', { endedAt: this.deps.kernel.iso() });
    this.updatePreview();
    this.live('success', null, 0);
    const agentId = this.reply.agentId;
    this.deps.kernel.timers.setTimeout(() => {
      if (!this.runs.driven(agentId) && this.deps.live.get(agentId)?.mood === 'success')
        this.deps.live.set(agentId, { mood: 'idle', activity: null, workingCount: 0 });
    }, SETTLE_MS);
    this.runs.dispatch(this.log);
  }

  private updatePreview(): void {
    const conversation = this.deps.state.conversation(this.log.conversationId);
    this.deps.state.putConversation({
      ...conversation,
      preview: this.draft.lastText().slice(0, 140),
      lastMessageId: this.draft.id ?? conversation.lastMessageId,
      lastMessageAt: this.deps.kernel.iso(),
    });
  }

  private openStep(kind: StepView['kind'], toolName: string | null): StepView {
    this.stepOrd += 1;
    const step: StepView = {
      id: this.deps.kernel.newId('stp'),
      ord: this.stepOrd,
      kind,
      status: kind === 'model' ? 'running' : 'pending',
      toolName,
      messageId: this.draft.id ?? null,
      errorCode: null,
      createdAt: this.deps.kernel.iso(),
      endedAt: null,
    };
    this.putStep(step);
    return step;
  }

  private closeStep(
    step: StepView | undefined,
    status: StepView['status'],
    errorCode: string | null = null,
  ): void {
    if (!step || step.endedAt !== null) return;
    const closed = { ...step, status, errorCode, endedAt: this.deps.kernel.iso() };
    if (step === this.modelStep) {
      this.modelStep = closed;
      this.event('step.finished', { stepId: step.id, status });
    }
    if (step === this.toolStep) this.toolStep = closed;
    this.putStep(closed);
  }

  private putStep(step: StepView): void {
    if (step.id === this.toolStep?.id) this.toolStep = step;
    if (step.kind === 'tool') this.deps.state.tools.update(step);
    this.runs.putStep(this.log, this.runId, step);
  }

  private event(type: Parameters<RunSimDeps['sessions']['append']>[1], payload: object): void {
    const runId = this.runId as RunView['id'];
    this.deps.sessions.append(this.log, type, payload as Record<string, unknown>, runId);
  }

  private live(mood: MockAgentLive['mood'], activity: KeyText | null, workingCount = 1): void {
    this.deps.live.set(this.reply.agentId, { mood, activity, workingCount });
  }
}
