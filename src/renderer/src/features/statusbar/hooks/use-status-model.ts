import { useEffect, useMemo, useRef } from 'react';
import { activityLine, legacyEntityId, legacyRoute, useQuery } from '@/services';
import { isBusyMood, resolveAgentLive, useAgentLiveStore } from '@/shared/agents';
import { translateMessage } from '@/shared/i18n/translate-message';
import type { RunningAgent } from '../components/AgentsItem';
import type { PendingDecision } from '../components/NeedsYouItem';
import { clockNow, useNow } from '@/shared/live';
import { toBellRows } from '../lib/bell';
import { needsYouCount, runningCount, unreadCount } from '../lib/counts';
import { hasPassedReset, usageProviders, withCountdown } from '../lib/usage';
import { useStatusData } from './use-status-data';

/**
 * Status bar data shaped for its items (L22 §9). The numbers (running, needs you, unread) are the
 * snapshot's: the lists only fill the popovers, so a list that is late, paged or missing an agent
 * never changes a count. The running rows are the snapshot's runs (an agent the list does not
 * know is an unnamed row), the live line follows `agents.live`; "Needs you" rows are the Core's
 * projection (`needsYou.list`) plus, on the web build, the fixture tasks and decisions the older
 * screens still hold; the bell's rows are `inbox.latest` where the Core serves it.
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

  // Providers whose usage window ran past its reset are read again (once per reading).
  const { refetchProviders } = data;
  const refetched = useRef(0);
  const elapsed = (now - readAt) / 1_000;
  const expired = data.providers.length > 0 && hasPassedReset(data.providers, elapsed);
  useEffect(() => {
    if (!expired || refetched.current === readAt) return;
    refetched.current = readAt;
    void refetchProviders().catch(() => undefined);
  }, [expired, readAt, refetchProviders]);

  const running = useMemo<RunningAgent[]>(() => {
    const list: RunningAgent[] = [];
    for (const row of status?.running ?? []) {
      const slug = legacyEntityId(row.agentId);
      if (list.some((item) => item.agentId === slug)) continue;
      const agent = agents.find((candidate) => candidate.id === slug);
      const live = agent ? resolveAgentLive(agent, agentLive[agent.id]) : undefined;
      list.push({
        agentId: slug,
        ...(agent ? { agent } : {}),
        mood: live && isBusyMood(live.mood) ? live.mood : 'working',
        activity: live?.activity ?? activityLine(row.activity, translateMessage) ?? '',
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

  // What only the web build's fixtures hold, next to the Core's count.
  const legacyPending =
    tasks.filter((task) => task.status === 'needs-you').length +
    inbox.filter((item) => item.kind === 'decision' && !item.read).length;
  const bellRows = useMemo(
    () =>
      data.latestInbox
        ? toBellRows(data.latestInbox, {
            translate: translateMessage,
            agentId: legacyEntityId,
            route: legacyRoute,
          })
        : undefined,
    [data.latestInbox],
  );
  const legacyUnread = data.inbox.filter((item) => !item.read).length;

  return {
    ...data,
    providers,
    running,
    pending,
    counts: {
      running: runningCount(status),
      needsYou: needsYouCount(status, legacyPending),
      unread: unreadCount(status, legacyUnread),
    },
    bellRows,
  };
}

export type StatusModel = ReturnType<typeof useStatusModel>;
