import type { DecisionExplain } from '@koda/contracts/entities/guardrails';
import type { Approval } from '@koda/contracts/entities/approval';
import type { MessageBlockEntity } from '@koda/contracts/entities/message-blocks';
import type { RunView } from '@koda/contracts/entities/session';
import type { ToolClass } from '@koda/contracts/entities/tool';
import type { ComputerActionClass, ComputerKind } from '@koda/contracts/views/computer';
import type { MockComputer, MockSession } from '../computer/state';
import type { MessageDraft } from './draft';

interface Action {
  kind: ComputerKind;
  class: ComputerActionClass;
  action: string;
  classes: ToolClass[];
  /** It asks each time, whatever the mode is. */
  asks?: true;
}

/** The tools of a page and of the screen that a scripted run can call (L23 §3.2). */
const ACTIONS: Record<string, Action> = {
  browser_open: { kind: 'browser', class: 'navigate', action: 'open', classes: ['computer'] },
  browser_snapshot: { kind: 'browser', class: 'observe', action: 'snapshot', classes: ['read'] },
  browser_click: { kind: 'browser', class: 'pointer', action: 'click', classes: ['computer'] },
  browser_download: {
    kind: 'browser',
    class: 'download',
    action: 'download',
    classes: ['write'],
    asks: true,
  },
  browser_take_over: {
    kind: 'browser',
    class: 'takeover',
    action: 'take_over',
    classes: ['read'],
  },
  computer: {
    kind: 'desktop',
    class: 'pointer',
    action: 'click',
    classes: ['computer'],
    asks: true,
  },
};

/** The first call of `computer` returns the screen, whatever action it named (R4591). */
const FIRST_LOOK = { class: 'observe', action: 'screenshot' } as const;

export type StartQuestion = Approval['details']['rows'];

export const isComputerTool = (name: string) => Object.hasOwn(ACTIONS, name);
export const computerClasses = (name: string) => ACTIONS[name]?.classes;

/** The computer half of one scripted tool call. */
export class ComputerCall {
  private readonly spec: Action;
  private session: MockSession | undefined;
  /** This call asked the question that starts the session. */
  private starts = false;

  private constructor(
    private readonly computer: MockComputer,
    private readonly run: RunView,
    spec: Action,
    private readonly args: Record<string, unknown>,
  ) {
    this.spec = spec;
    this.session = computer.of(run.id, spec.kind);
  }

  static of(computer: MockComputer, run: RunView, name: string, args: Record<string, unknown>) {
    const spec = ACTIONS[name];
    return spec && new ComputerCall(computer, run, spec, args);
  }

  get takingOver(): boolean {
    return this.spec.class === 'takeover' && this.session?.view.state === 'taken_over';
  }

  get ended(): boolean {
    return this.session?.view.state === 'ended';
  }

  owns(session: MockSession): boolean {
    return this.session === session;
  }

  /** Why the call cannot start: use of the screen is off, or the system does not let Koda. */
  refused(): 'computer.disabled' | 'computer.permission_missing' | undefined {
    const { browser, desktop } = this.computer.status();
    if (this.spec.kind === 'browser') return browser.enabled ? undefined : 'computer.disabled';
    if (!desktop.enabled) return 'computer.disabled';
    const { screen, accessibility } = desktop.permissions;
    if (screen === 'granted' && accessibility === 'granted') return undefined;
    this.computer.permissionMissing();
    return 'computer.permission_missing';
  }

  /** What L09 says about the call, on top of the rules and the mode. */
  decide(base: DecisionExplain): DecisionExplain {
    if (base.decision !== 'allow') return base;
    if (!this.spec.asks) return base;
    return { decision: 'ask', reasons: ['mode_ask'], alwaysOffered: false };
  }

  /** The rows of the question before a session of the screen (L23 §5.5), or undefined. */
  startQuestion(): StartQuestion | undefined {
    if (this.spec.kind !== 'desktop' || this.session) return undefined;
    this.starts = true;
    this.session = this.computer.start(this.run, 'desktop');
    return [
      { labelKey: 'computer.desktop.start_warning', value: 'true' },
      ...(this.session.view.askEveryAction
        ? [{ labelKey: 'computer.desktop.start_asks_every_action', value: 'true' }]
        : []),
    ];
  }

  asked(): void {
    if (this.session?.view.state === 'active') this.computer.set(this.session, 'awaiting_approval');
  }

  answered(allowed: boolean): void {
    const { session } = this;
    if (session?.view.state !== 'awaiting_approval') return;
    if (!allowed && this.starts) return this.computer.end(session, 'stopped_by_user');
    if (this.starts) session.controlled = true;
    this.computer.set(session, 'active');
    if (allowed) return;
    const { class: actionClass, action } = this.spec;
    this.computer.act(session, { class: actionClass, action, result: 'denied' });
  }

  begin(): void {
    this.session ??= this.computer.start(this.run, this.spec.kind);
    if (this.spec.class !== 'takeover') return;
    const { kind, reason } = this.args;
    this.computer.takeOver(this.session, {
      reasonKey: `computer.takeover.${typeof kind === 'string' ? kind : 'other'}`,
      reason: typeof reason === 'string' ? reason : '',
    });
  }

  /** Class and picture for the row of the call (R4825). */
  finish() {
    const { session, spec, args } = this;
    if (!session || this.ended || spec.class === 'takeover') return { actionClass: spec.class };
    const { class: actionClass, action } = this.starts ? FIRST_LOOK : spec;
    const url = typeof args['url'] === 'string' ? args['url'] : undefined;
    const frame = this.computer.act(session, { class: actionClass, action, result: 'ok' }, url);
    return { actionClass, ...(frame ? { frame } : {}) };
  }
}

/** The block `computer` of each session of a run, kept as the session is (L23 §9). */
export function computerCards(computer: MockComputer, runId: string, draft: MessageDraft) {
  const cards = new Map<string, number>();
  return computer.onChange(({ view, actions }) => {
    if (view.runId !== runId) return;
    // An action without a picture leaves the one before it.
    const frame = actions.findLast(({ hadPicture }) => hadPicture)?.frame;
    const block: Extract<MessageBlockEntity, { type: 'computer' }> = {
      type: 'computer',
      computerSessionId: view.id,
      kind: view.kind,
      state: view.state,
      agentId: view.agentId,
      ...(view.pausedBy ? { pausedBy: view.pausedBy } : {}),
      ...(view.takeover ? { takeover: view.takeover } : {}),
      ...(view.endReason ? { endReason: view.endReason } : {}),
      ...(frame ? { lastFrame: frame } : {}),
    };
    cards.set(view.id, draft.putBlock(cards.get(view.id), block));
  });
}
