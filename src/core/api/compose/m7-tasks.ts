import { settingDef } from '@koda/contracts/settings';
import { createEventCursors, createWorkEvents, type WorkEvents } from '../../db';
import type { GuardrailsPolicy } from '../../guardrails';
import type { ToolsModule } from '../../tools';
import { createTaskBoard, type BoardAgent, type RunFacts, type TaskBoard } from '../../work/board';
import type { Kernel } from './types';

const DEPTH_KEY = 'guardrails.tasks.maxChainDepth';
/** The default of L09 §5.6.3, for a row that is missing or was reset. */
const DEPTH = 2;

interface AgentRow {
  id: string;
  name: string;
  state: string;
}

interface RunRow {
  root_run_id: string;
  session_id: string;
  agent_id: string;
  chain_depth: number;
  purpose: string;
  task_id: string | null;
}

export interface Tasks {
  board: TaskBoard;
  /** The durable consumers of tasks and what follows them (L18 §2.5). */
  events: WorkEvents;
  /** Catches up with the stored events; every consumer has to be registered by then. */
  start(): void;
}

/**
 * The board of L17 over the kernel's database. The SQL below is the one place that reads agents,
 * repositories, runs and tool calls for it.
 */
export function buildTasks(
  k: Kernel,
  deps: { policy: GuardrailsPolicy; tools: ToolsModule },
): Tasks {
  const { conn } = k.db;
  const agents = "select id, name, state from agents where state <> 'deleting'";
  const agent = conn.prepare(`${agents} and id = ?`);
  const everyone = conn.prepare(`${agents} order by sort_key, id`);
  const repo = conn.prepare('select 1 from repos where id = ?');
  const run = conn.prepare(
    'select root_run_id, session_id, agent_id, chain_depth, purpose, task_id from runs where id = ?',
  );
  // A call whose outcome is unknown may have created its task, so it counts.
  const created = conn
    .prepare(
      `select count(*) from tool_calls where run_id = ? and tool_name = 'task_create'
          and status in ('done', 'unknown')`,
    )
    .pluck();
  const toAgent = ({ id, name, state }: AgentRow): BoardAgent => ({
    id,
    name,
    archived: state === 'archived',
  });
  const agentOf = (id: string) => {
    const row = agent.get(id) as AgentRow | undefined;
    return row ? toAgent(row) : undefined;
  };

  function facts(runId: string): RunFacts | undefined {
    const row = run.get(runId) as RunRow | undefined;
    if (!row) return undefined;
    return {
      runId,
      rootRunId: row.root_run_id,
      agentId: row.agent_id,
      chainDepth: row.chain_depth,
      mode: deps.policy.guardrails.effectiveMode(runId),
      tainted: deps.policy.taint.state(row.session_id) === 'tainted',
      routesTaskId: row.purpose === 'routing' ? row.task_id : null,
    };
  }

  const board = createTaskBoard({
    db: k.db,
    feed: k.feed,
    clock: k.clock,
    ids: k.ids,
    events: k.events,
    domainBus: k.domainBus,
    agents: {
      get: agentOf,
      all: () => (everyone.all() as AgentRow[]).map(toAgent),
      leadId() {
        const id = k.settings.get('workspace.leadAgentId');
        const lead = typeof id === 'string' ? agentOf(id) : undefined;
        return lead && !lead.archived ? lead.id : null;
      },
    },
    runs: { facts, tasksCreated: (runId) => created.get(runId) as number },
    repoExists: (id) => repo.get(id) !== undefined,
    maxChainDepth() {
      const value = settingDef(DEPTH_KEY)?.schema.safeParse(k.settings.get(DEPTH_KEY));
      return value?.success && typeof value.data === 'number' ? value.data : DEPTH;
    },
  });
  deps.tools.registerWork(board.tools);

  const events = createWorkEvents({
    db: k.db,
    clock: k.clock,
    cursors: createEventCursors(k),
    onFeedAppended: (handler) => k.bus.on('feed.appended', () => handler()),
    warn: (message, fields) => k.logger.warn(message, fields),
  });
  board.follow(events);
  k.bus.on('core.stopping', () => events.stop());
  return { board, events, start: () => events.start() };
}
