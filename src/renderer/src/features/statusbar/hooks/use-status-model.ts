import { useMemo } from 'react';
import { isBusyMood, resolveAgentLive, useAgentLiveStore } from '@/shared/agents';
import type { RunningAgent } from '../components/AgentsItem';
import type { PendingDecision } from '../components/NeedsYouItem';
import { busySince } from '../lib/busy-since';
import { usageProviders } from '../lib/usage';
import { useLiveStatus } from './use-live-status';
import { useStatusData } from './use-status-data';
import { appStartedAt } from '@/shared/live';

/** When the bar first loaded; anchors made-up start times for agents without a session. */
const loadedAt = appStartedAt();

/** Status bar data shaped for its items: live usage, running agents, pending decisions. */
export function useStatusModel() {
  const data = useStatusData();
  const { status, agents, conversations, tasks, inbox } = data;
  const live = useLiveStatus(data.providers, status);
  const providers = useMemo(() => usageProviders(live.providers), [live.providers]);
  const agentLive = useAgentLiveStore((state) => state.live);

  const running = useMemo<RunningAgent[]>(() => {
    const sessionsByAgent = new Map<string, number>();
    for (const conversation of conversations) {
      if (conversation.kind !== 'session') continue;
      const started = Date.parse(conversation.updatedAt) - 6 * 60_000;
      for (const id of conversation.agentIds) {
        sessionsByAgent.set(id, Math.min(sessionsByAgent.get(id) ?? started, started));
      }
    }
    const list: RunningAgent[] = [];
    agents.forEach((agent, index) => {
      const { mood, activity } = resolveAgentLive(agent, agentLive[agent.id]);
      if (!isBusyMood(mood)) return;
      // Live runs start when they started; agents busy in the data get a plausible start.
      const startedAt =
        busySince(agent.id) ?? sessionsByAgent.get(agent.id) ?? loadedAt - (index + 2) * 7 * 60_000;
      list.push({ agent, mood, activity: activity ?? '', startedAt });
    });
    return list;
  }, [agents, conversations, agentLive]);

  const pending = useMemo<PendingDecision[]>(() => {
    const fromTasks = tasks
      .filter((task) => task.status === 'needs-you')
      .map((task) => ({
        id: task.id,
        title: task.title,
        detail: task.waitingReason ?? task.key,
        href: `/tasks/${task.id}`,
        agent: agents.find((agent) => agent.id === task.assigneeAgentId),
      }));
    const fromInbox = inbox
      .filter((item) => item.kind === 'decision' && !item.read)
      .map((item) => ({
        id: item.id,
        title: item.title,
        detail: item.body,
        href: item.href,
        agent: agents.find((agent) => agent.id === item.agentId),
      }));
    const list = [...fromTasks, ...fromInbox];
    if (list.length) return list;
    return agents
      .map((agent) => ({ agent, now: resolveAgentLive(agent, agentLive[agent.id]) }))
      .filter(({ now }) => now.mood === 'waiting')
      .map(({ agent, now }) => ({
        id: agent.id,
        title: now.activity ?? agent.name,
        detail: agent.name,
        href: `/chat/dm-${agent.id}`,
        agent,
      }));
  }, [agents, tasks, inbox, agentLive]);

  return { ...data, providers, live, running, pending };
}

export type StatusModel = ReturnType<typeof useStatusModel>;
