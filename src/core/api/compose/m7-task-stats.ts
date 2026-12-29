import type { AgentStats } from '@koda/contracts/entities/agent';
import { resolveZone } from '../../usage';
import type { TaskBoard } from '../../work/board';
import type { AgentsFacade } from '../routes/agents';
import type { Kernel } from './types';

/** `agents.get` with the tasks the agent finished (L10 §5.6.3). */

const DAY_MS = 86_400_000;
/** Today and the six days before it. */
const DAYS_BEFORE = 6;

type Get = NonNullable<AgentsFacade['get']>;

export function withTaskStats<T extends { get: Get }>(
  k: Kernel,
  agents: T,
  board: Pick<TaskBoard, 'reads'>,
): T {
  function tasksDone(agentId: string): number {
    const setting = k.settings.get('timezone');
    const zone = resolveZone(typeof setting === 'string' ? setting : 'auto', k.clock.zone());
    const format = new Intl.DateTimeFormat('en-CA', {
      timeZone: zone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    const now = k.clock.now();
    // Calendar days, so a day of 23 or 25 hours counts once.
    const noon = Date.parse(`${format.format(now)}T12:00:00Z`);
    const first = new Date(noon - DAYS_BEFORE * DAY_MS).toISOString().slice(0, 10);
    return board.reads
      .doneBy(agentId, now - (DAYS_BEFORE + 2) * DAY_MS)
      .filter((at) => format.format(at) >= first).length;
  }
  // The ledger is reported from M8 on (R4124). Until then its figures are unknown, not zero.
  const stats = (agentId: string): AgentStats => ({
    messages: null,
    tasksDone: tasksDone(agentId),
    tokensThisWeek: null,
    costThisWeekUsd: null,
    tokensByDay: null,
  });
  return {
    ...agents,
    get: async (...input: Parameters<Get>) => {
      const agent = await agents.get(...input);
      return { ...agent, stats: stats(agent.id) };
    },
  };
}
