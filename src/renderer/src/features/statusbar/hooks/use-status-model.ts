import { useMemo } from 'react';
import { activityLine, legacyEntityId, legacyRoute, useQuery } from '@/services';
import { isBusyMood, resolveAgentLive, useAgentLiveStore } from '@/shared/agents';
import { translateMessage } from '@/shared/i18n/translate-message';
import type { RunningAgent } from '../components/AgentsItem';
import type { PendingDecision } from '../components/NeedsYouItem';
import { clockNow, useNow } from '@/shared/live';
import { usageProviders, withCountdown } from '../lib/usage';
import { useStatusData } from './use-status-data';

/**
 * Status bar data shaped for its items (L22 §9): the running agents are the snapshot's runs (with
 * the start time the Core gives), the live line follows `agents.live`; "Needs you" is the Core's
 * projection (`needsYou.list`) plus, on the web build, the fixture tasks and decisions the older
 * screens still hold.
 */
export function useStatusModel() {
  const data = useStatusData();
  const { status, agents, tasks, inbox } = data;
  // Reset timers count down from the moment the providers were read.
  const readAt = useMemo(() => (data.providers ? clockNow() : 0), [data.providers]);
  const now = useNow(10_000);
  const providers = useMemo(
    () => usageProviders(withCountdown(data.providers, (now - readAt) / 1_000)),
    [data.providers, now, readAt],
  );
  const agentLive = useAgentLiveStore((state) => state.live);
  const needsYou = useQuery('needsYou.list', {});

  const running = useMemo<RunningAgent[]>(() => {
    const list: RunningAgent[] = [];
    for (const row of status?.running ?? []) {
      const agent = agents.find((candidate) => candidate.id === legacyEntityId(row.agentId));
      if (!agent || list.some((item) => item.agent.id === agent.id)) continue;
      const { mood, activity } = resolveAgentLive(agent, agentLive[agent.id]);
      list.push({
        agent,
        mood: isBusyMood(mood) ? mood : 'working',
        activity: activity ?? activityLine(row.activity, translateMessage) ?? '',
        startedAt: Date.parse(row.startedAt),
        runId: row.runId,
      });
    }
    return list;
  }, [agents, agentLive, status?.running]);

  const pending = useMemo<PendingDecision[]>(() => {
    const fromCore = (needsYou.data?.items ?? []).map((row) => ({
      id: row.key,
      title: 'raw' in row.title ? row.title.raw : translateMessage(row.title),
      href: legacyRoute(row.href),
      agent: agents.find((agent) => agent.id === legacyEntityId(row.agentId ?? '')),
    }));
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
    return [...fromCore, ...fromTasks, ...fromInbox];
  }, [agents, tasks, inbox, needsYou.data]);

  return { ...data, providers, running, pending };
}

export type StatusModel = ReturnType<typeof useStatusModel>;
