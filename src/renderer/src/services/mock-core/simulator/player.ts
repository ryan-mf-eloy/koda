import type { Approval } from '@koda/contracts/entities/approval';
import { KodaError } from '@koda/contracts/errors';
import type { MessageEntity } from '@koda/contracts/entities/message';
import type { MessageBlockEntity } from '@koda/contracts/entities/message-blocks';
import type { RunView, StepView } from '@koda/contracts/entities/session';
import type { KeyText } from '@koda/contracts/text';
import type { MockAgentLive } from './live';
import { SETTLE_MS, compile, toolActivity, toolTarget, type PlaybackAction } from './playback';
import type { SimReply } from './replies';
import type { MockRuns, RunSimDeps } from './runs';
import { ASKING_TOOLS } from './scripts';
import type { ConversationLog } from './sessions';

type WorkBlock = Extract<MessageBlockEntity, { type: 'work' }>;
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
  private message: MessageEntity | undefined;
  private blocks: MessageBlockEntity[] = [];
  private textIndex: number | undefined;
  private text = '';
  private workIndex: number | undefined;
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
    this.actions = compile(reply.script, reply.after);
    this.title = deps.state.conversation(log.conversationId).title || 'chat';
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
    if (this.waiting) {
      if (this.decision) this.applyDecision();
      return;
    }
    this.schedule();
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
    if (this.textIndex !== undefined) this.closeText();
    if (this.message) this.completeMessage('stopped');
    this.closeStep(this.toolStep, 'cancelled');
    this.closeStep(this.modelStep, 'cancelled');
    const run = this.deps.sessions.run(this.runId).run;
    this.runs.transition(this.log, run, 'cancelled', {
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
      case 'think':
        this.message = this.deps.sessions.addMessage(
          this.log,
          { kind: 'agent', agentId: this.reply.agentId },
          [],
          { streaming: true, status: 'streaming' },
        );
        this.deps.sessions.touch(this.log);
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
        this.markWorkDone();
        this.textIndex = this.blocks.length;
        this.text = '';
        this.setBlock(this.textIndex, { type: 'text', markdown: '' }, 'message.block_snapshot');
        this.live('speaking', {
          key: 'agent.activity.replying',
          params: { conversation: this.title },
        });
        return 'next';
      case 'token':
        this.delta(action.text);
        return 'next';
      case 'text-close':
        this.closeText();
        return 'next';
      case 'after':
        for (const block of action.blocks)
          this.setBlock(this.blocks.length, block, 'message.block_closed');
        return 'next';
      case 'finish':
        this.finish();
        return 'next';
    }
  }

  private requestTool(action: ToolAction): 'next' | 'wait' {
    if (this.workIndex === undefined) {
      this.workIndex = this.blocks.length;
      this.blocks.push({ type: 'work', status: 'running', durationSeconds: 0, calls: [] });
    }
    const work = this.work();
    work.calls = [...work.calls, { ...action.row, status: 'running' }];
    this.setBlock(this.workIndex, work, 'message.block_snapshot');
    this.toolStep = this.openStep('tool', action.name);
    const ids = { stepId: this.toolStep.id, runId: this.runId };
    this.event('tool.requested', { ...ids, toolName: action.name, classes: [] });
    if (!ASKING_TOOLS.has(action.name)) {
      this.event('tool.decided', { ...ids, decision: 'allow', reasonCodes: [] });
      this.startTool(action);
      return 'next';
    }
    const run = this.deps.sessions.run(this.runId).run;
    const approval = this.deps.approvals.create({
      run,
      messageId: this.message?.id ?? null,
      stepId: this.toolStep.id,
      toolName: action.name,
      target: toolTarget(action.args) ?? null,
    });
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
      this.setRow('failed');
      this.cursor += 2; // the call and its `tool-done`
    } else {
      this.startTool(action);
      this.cursor += 1;
    }
    this.decision = null;
    this.schedule();
  }

  private startTool(action: ToolAction): void {
    if (!this.toolStep) return;
    this.putStep({ ...this.toolStep, status: 'running' });
    const activity = toolActivity(action.name, action.args);
    this.event('tool.started', {
      stepId: this.toolStep.id,
      runId: this.runId,
      idempotencyKey: this.toolStep.id,
      activityKey: activity.key,
    });
    this.live('working', activity);
  }

  private finishTool(): void {
    if (!this.toolStep) return;
    this.event('tool.finished', {
      stepId: this.toolStep.id,
      runId: this.runId,
      resultBytes: 0,
      truncated: false,
    });
    this.closeStep(this.toolStep, 'done');
    this.toolStep = undefined;
    this.setRow('done');
  }

  private setRow(status: 'done' | 'failed'): void {
    if (this.workIndex === undefined) return;
    const work = this.work();
    const calls = work.calls.map((row, i) =>
      i === work.calls.length - 1 ? { ...row, status } : row,
    );
    const seconds = Math.max(1, Math.round(calls.length * 0.7));
    this.setBlock(
      this.workIndex,
      { ...work, calls, durationSeconds: seconds },
      'message.block_snapshot',
    );
  }

  private markWorkDone(): void {
    if (this.workIndex === undefined) return;
    const work = this.work();
    if (work.status === 'done') return;
    this.setBlock(this.workIndex, { ...work, status: 'done' }, 'message.block_closed');
  }

  private work(): WorkBlock {
    const block = this.workIndex === undefined ? undefined : this.blocks[this.workIndex];
    return block?.type === 'work'
      ? { ...block }
      : { type: 'work', status: 'running', durationSeconds: 0, calls: [] };
  }

  private delta(token: string): void {
    const message = this.message;
    if (!message || this.textIndex === undefined) return;
    const offset = this.text.length;
    this.text += token;
    this.blocks[this.textIndex] = { type: 'text', markdown: this.text };
    this.syncMessage();
    this.log.streaming.set(message.id, {
      messageId: message.id,
      blockIndex: this.textIndex,
      text: this.text,
    });
    this.deps.sessions.publish(this.log, {
      kind: 'delta',
      messageId: message.id,
      blockIndex: this.textIndex,
      channel: 'text',
      offset,
      text: token,
      afterSeq: this.log.events.length,
    });
  }

  private closeText(): void {
    if (this.textIndex === undefined) return;
    if (this.message) this.log.streaming.delete(this.message.id);
    this.setBlock(this.textIndex, { type: 'text', markdown: this.text }, 'message.block_closed');
    this.textIndex = undefined;
  }

  private finish(): void {
    this.markWorkDone();
    this.closeStep(this.modelStep, 'done');
    if (this.message) this.completeMessage('complete');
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

  private completeMessage(status: 'complete' | 'stopped'): void {
    const message = this.message;
    if (!message) return;
    this.log.streaming.delete(message.id);
    this.event('message.completed', { messageId: message.id, status });
    const { streaming: _streaming, ...rest } = message;
    this.message = { ...rest, blocks: this.blocks, status };
    this.syncMessage();
    this.deps.sessions.touch(this.log);
  }

  private updatePreview(): void {
    const conversation = this.deps.state.conversation(this.log.conversationId);
    const last = [...this.blocks].reverse().find((block) => block.type === 'text');
    this.deps.state.putConversation({
      ...conversation,
      preview: (last?.type === 'text' ? last.markdown : '').slice(0, 140),
      lastMessageId: this.message?.id ?? conversation.lastMessageId,
      lastMessageAt: this.deps.kernel.iso(),
    });
  }

  private setBlock(
    index: number,
    block: MessageBlockEntity,
    type: 'message.block_snapshot' | 'message.block_closed',
  ): void {
    this.blocks[index] = block;
    this.syncMessage();
    if (this.message) this.event(type, { messageId: this.message.id, index, block });
  }

  /** Mirrors the blocks into the stored message (`messages.list` reads it). */
  private syncMessage(): void {
    const message = this.message;
    if (!message) return;
    const stored = this.log.messages.find((row) => row.message.id === message.id);
    const next = { ...message, blocks: [...this.blocks] };
    this.message = next;
    if (stored) stored.message = next;
  }

  private openStep(kind: StepView['kind'], toolName: string | null): StepView {
    this.stepOrd += 1;
    const step: StepView = {
      id: this.deps.kernel.newId('stp'),
      ord: this.stepOrd,
      kind,
      status: kind === 'model' ? 'running' : 'pending',
      toolName,
      messageId: this.message?.id ?? null,
      errorCode: null,
      createdAt: this.deps.kernel.iso(),
      endedAt: null,
    };
    this.putStep(step);
    return step;
  }

  private closeStep(step: StepView | undefined, status: StepView['status']): void {
    if (!step || step.endedAt !== null) return;
    const closed = { ...step, status, endedAt: this.deps.kernel.iso() };
    if (step === this.modelStep) {
      this.modelStep = closed;
      this.event('step.finished', { stepId: step.id, status });
    }
    if (step === this.toolStep) this.toolStep = closed;
    this.putStep(closed);
  }

  private putStep(step: StepView): void {
    if (step.id === this.toolStep?.id) this.toolStep = step;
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
