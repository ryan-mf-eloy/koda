import type { ReactNode } from 'react';
import type { StatusModel } from '../hooks/use-status-model';
import type { BellRow } from '../lib/bell';
import type { StatusItemId } from '../lib/overflow';
import { AgentsItem } from './AgentsItem';
import { BranchItem } from './BranchItem';
import { HostsItem } from './HostsItem';
import { KillSwitchItem } from './KillSwitchItem';
import { MemoryItem } from './MemoryItem';
import { NeedsYouItem } from './NeedsYouItem';
import { NotificationsItem } from './NotificationsItem';
import { PortsItem } from './PortsItem';
import { SyncItem } from './SyncItem';
import { TerminalsItem } from './TerminalsItem';
import { TodayItem } from './TodayItem';

export interface StatusEntry {
  id: StatusItemId;
  render: (measure?: boolean) => ReactNode;
}

/**
 * The bell's rows: the Core's latest items where it serves them, and the web build's fixture
 * inbox next to them; `undefined` when no source serves rows (the popover then says so).
 */
function notificationRows(model: StatusModel): BellRow[] | undefined {
  const legacy: BellRow[] = model.served.inbox
    ? model.inbox.map((item) => ({
        id: item.id,
        title: item.title,
        body: item.body,
        href: item.href,
        at: item.at,
        read: item.read,
        ...(item.agentId ? { agentId: item.agentId } : {}),
      }))
    : [];
  if (!model.bellRows && !model.served.inbox) return undefined;
  return [...(model.bellRows ?? []), ...legacy];
}

/** Activity items shown after the usage chips. */
export function centerEntries(model: StatusModel): StatusEntry[] {
  const { counts } = model;
  const entries: StatusEntry[] = [
    {
      id: 'agents',
      render: (measure) => (
        <AgentsItem running={model.running} count={counts.running} measure={measure} />
      ),
    },
  ];
  // The count is the Core's; the chip shows while anything waits, however few rows came back.
  if (counts.needsYou !== null && counts.needsYou > 0) {
    const count = counts.needsYou;
    entries.push({
      id: 'needsYou',
      render: (measure) => <NeedsYouItem pending={model.pending} count={count} measure={measure} />,
    });
  }
  return entries;
}

/** Environment items on the right, in display order. What the Core does not measure is left out. */
export function rightEntries(model: StatusModel): StatusEntry[] {
  const { status, counts } = model;
  if (!status) return [];
  const entries: StatusEntry[] = [
    {
      id: 'today',
      render: (measure) => (
        <TodayItem
          tokens={status.todayTokens}
          costUsd={status.todayCostUsd}
          unpricedRequests={status.today.unpricedRequests}
          estimatedRequests={status.today.estimatedRequests}
          measure={measure}
        />
      ),
    },
  ];
  if (status.branch) {
    entries.push({
      id: 'branch',
      render: (measure) => (
        <BranchItem branch={status.branch} ci={status.ci} repos={model.repos} measure={measure} />
      ),
    });
  }
  // Terminals and hosts have a source on the web build only until the Core measures them: an
  // item with no source says nothing instead of "0" or "1/1" above an empty list.
  const terminals = status.terminals;
  if (model.served.terminals || (terminals !== null && terminals > 0)) {
    entries.push({
      id: 'terminals',
      render: (measure) => (
        <TerminalsItem
          count={model.terminals.length || (terminals ?? 0)}
          terminals={model.terminals}
          measure={measure}
        />
      ),
    });
  }
  // `null` is "not measured": the item says so. An empty list is "no ports": nothing to show.
  if (status.ports === null || status.ports.length > 0) {
    entries.push({
      id: 'ports',
      render: (measure) => <PortsItem ports={status.ports} measure={measure} />,
    });
  }
  entries.push({
    id: 'memory',
    render: (measure) => (
      <MemoryItem bytes={status.memoryBytes} processes={status.processes} measure={measure} />
    ),
  });
  const { hostsOnline, hostsTotal } = status;
  if (model.served.hosts && hostsOnline !== null && hostsTotal !== null) {
    entries.push({
      id: 'hosts',
      render: (measure) => (
        <HostsItem hosts={model.hosts} online={hostsOnline} total={hostsTotal} measure={measure} />
      ),
    });
  }
  if (status.sync !== 'none') {
    const sync = status.sync;
    entries.push({
      id: 'sync',
      render: (measure) => (
        <SyncItem
          initial={sync}
          lastSuccessAt={status.syncDetail.lastSuccessAt}
          measure={measure}
        />
      ),
    });
  }
  entries.push(
    {
      id: 'notifications',
      render: (measure) => (
        <NotificationsItem
          unread={counts.unread}
          rows={notificationRows(model)}
          agents={model.agents}
          measure={measure}
        />
      ),
    },
    {
      id: 'killSwitch',
      render: (measure) => (
        <KillSwitchItem guardrails={status.guardrails} agents={model.agents} measure={measure} />
      ),
    },
  );
  return entries;
}
