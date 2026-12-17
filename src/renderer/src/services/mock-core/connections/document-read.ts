import type { RunView, StepView } from '@koda/contracts/entities/session';
import { checkFormValues, type AnswerValue, type AskField } from '@koda/contracts/lib/form-answer';
import type { InputOf } from '../../procedures';
import { fail, result } from '../kernel';
import type { Question } from '../simulator/questions';
import type { MockRuns, RunSimDeps } from '../simulator/runs';
import type { MockState } from '../state';
import type { Server } from './server';
import { ok, ttl } from './shared';

const fields: AskField[] = [{ id: 'section', kind: 'text', label: 'Section', required: true }];
type Response = InputOf<'mcp.respondElicitation'>;
type Outcome = Response['action'] | 'expired';
export interface DocumentRead {
  clientId: string;
  serverId: Server['view']['id'];
  configHash: string;
  revision: number;
  name: string;
  agentId: RunView['agentId'];
  runId: RunView['id'];
  sessionId: RunView['sessionId'];
  stepId: StepView['id'];
  outcome?: Outcome;
}

function availableTo({ view, config }: Server, agentId: string) {
  if (view.origin !== 'user' || config.hostId || view.accountId || !view.consentSummary)
    return false;
  if (view.attention || !view.enabled || view.status !== 'running') return false;
  const { scope } = view;
  return scope.kind === 'workspace' || (scope.kind === 'agent' && scope.id === agentId);
}

function supportsRead(row: Server, agentId: string, name: string) {
  if (!availableTo(row, agentId)) return false;
  const { tools } = row;
  const read = tools.find((tool) => tool.exposedName === name && tool.name === 'read_document');
  return (
    read?.state === 'approved' && read.enabled && read.risk.length === 1 && read.risk[0] === 'read'
  );
}

export function documentRead(
  state: MockState,
  run: RunView,
  step: StepView,
  clientId?: string,
): DocumentRead | undefined {
  if (!clientId || !step.toolName || run.runtime !== 'native') return;
  const name = step.toolName;
  const choices = [...state.connections.servers.values()].filter((s) =>
    supportsRead(s, run.agentId, name),
  );
  const [server] = choices;
  if (!server || choices.length !== 1) return;
  return {
    clientId,
    serverId: server.view.id,
    configHash: server.view.configHash,
    // Every server change advances this journal, even a restart with the same configuration.
    revision: server.logs.head,
    name,
    agentId: run.agentId,
    runId: run.id,
    sessionId: run.sessionId,
    stepId: step.id,
  };
}

export function currentRead(deps: RunSimDeps, read: DocumentRead) {
  const { state, sessions } = deps;
  const server = state.connections.servers.get(read.serverId);
  if (
    !server ||
    server.logs.head !== read.revision ||
    server.view.configHash !== read.configHash ||
    !supportsRead(server, read.agentId, read.name)
  )
    return;
  const log = sessions.all().find((row) => row.sessionId === read.sessionId);
  if (!log) return;
  const conversation = state.conversations.get(log.conversationId);
  if (conversation?.status !== 'active' || conversation.leadAgentId !== read.agentId) return;
  if (!state.agents.some((a) => a.id === read.agentId && a.state !== 'archived')) return;
  const run = log.runs.find((r) => r.id === read.runId && r.agentId === read.agentId);
  return run ? { log, run } : undefined;
}

function validate({ action, values }: Response) {
  if (action === 'cancel' || action === 'decline') {
    if (values !== undefined) fail('rpc.invalid_input');
    return;
  }
  if (action !== 'accept' || !values || typeof values !== 'object' || Array.isArray(values))
    fail('rpc.invalid_input');
  try {
    checkFormValues(fields, values as Record<string, AnswerValue>);
  } catch {
    fail('rpc.invalid_input');
  }
}

interface Pending {
  read: DocumentRead;
  deadline: number;
  timer: unknown;
}

export class DocumentQuestions {
  private readonly pending = new Map<string, Pending>();
  constructor(
    private readonly deps: RunSimDeps,
    private readonly runs: MockRuns,
  ) {}

  ask(read: DocumentRead): Question {
    const { kernel } = this.deps;
    const id = kernel.newId('eli');
    const deadline = kernel.now() + ttl;
    const timer = kernel.timers.setTimeout(() => this.finish(id, 'expired'), ttl);
    this.pending.set(id, { read, deadline, timer });
    return {
      type: 'form',
      id,
      expiresAt: new Date(deadline).toISOString(),
      title: 'Which section should I read?',
      submitLabel: 'Read',
      fields,
    };
  }

  respond(input: Response, clientId: string) {
    const { id, action } = input;
    const entry = this.pending.get(id);
    if (!entry) fail('mcp.elicitation_expired');
    const { read, deadline } = entry;
    if (read.clientId !== clientId) fail('rpc.forbidden');
    if (
      this.deps.kernel.now() >= deadline ||
      currentRead(this.deps, read)?.run.state !== 'waiting_input'
    ) {
      this.finish(id, 'expired');
      fail('mcp.elicitation_expired');
    }
    validate(input);
    this.finish(id, action);
    return result(ok, this.deps.kernel.head);
  }

  private finish(id: string, outcome: Outcome) {
    const entry = this.pending.get(id);
    if (!entry) return;
    this.pending.delete(id);
    this.deps.kernel.timers.clearTimeout(entry.timer);
    const { read } = entry;
    read.outcome = outcome;
    const found = this.deps.sessions.findBlock(id);
    const player = this.runs.player(read.runId);
    if (!player || found?.stored.runId !== read.runId || found.stored.sessionId !== read.sessionId)
      return;
    const { log, stored, index, block } = found;
    if (block.type !== 'form') return;
    const expired = outcome === 'expired';
    const closedReason = expired
      ? ('expired' as const)
      : outcome === 'cancel'
        ? ('cancelled' as const)
        : undefined;
    const resolved = closedReason
      ? { ...block, closedReason, expiresAt: this.deps.kernel.iso() }
      : { ...block, submitted: true };
    player.inputAnswered(index, resolved, expired);
    this.deps.sessions.updateBlock(log, stored, index, resolved, 'mcp.respondElicitation');
  }

  expire(matches: (read: DocumentRead) => boolean) {
    for (const [id, { read }] of this.pending) if (matches(read)) this.finish(id, 'expired');
  }
}
