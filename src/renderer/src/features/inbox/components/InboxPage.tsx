import { CheckCheck, Inbox } from 'lucide-react';
import { useEffect, useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { Button, ComingSoon, Page, PageHeader, Tabs, toast } from '@/design-system/primitives';
import type { InboxItem } from '@/domain';
import { isUnavailable, services, useAgentViews, useResource } from '@/services';
import { RightPanelContent, useLayout, usePageTab } from '@/shared/layout';
import { useElementWidth } from '../hooks/use-element-width';
import { useInboxKeys } from '../hooks/use-inbox-keys';
import { FILTERS, stepSelection, unreadCounts, visibleItems } from '../lib/inbox-logic';
import { useInboxStore } from '../store';
import { CaughtUp } from './CaughtUp';
import { InboxList } from './InboxList';
import { InboxPreview } from './InboxPreview';
import { InboxSkeleton } from './InboxSkeleton';

const WIDE = 820;

/** /inbox — everything that happened while you were away, most urgent first. */
export function InboxPage() {
  const { t } = useTranslation('inbox');
  const navigate = useNavigate();
  const source = useResource(() => services.inbox.list(), []);
  const agentList = useAgentViews();
  const store = useInboxStore();
  const { items, seeded, filter, snoozed, showRead } = store;
  const bodyRef = useRef<HTMLDivElement>(null);
  const width = useElementWidth(bodyRef);
  // Wide: list + preview side by side. Narrow: the preview moves to the right panel (if open).
  // Mounting panel content only narrows the page further, so this never oscillates.
  const wide = width === 0 || width >= WIDE;
  const panelOpen = useLayout((state) => state.rightPanelOpen);
  const previewInPanel = !wide && panelOpen;

  useEffect(() => {
    if (source.status === 'ready') useInboxStore.getState().seed(source.data);
  }, [source.status, source.data]);

  const agents = useMemo(
    () => new Map((agentList.data ?? []).map((agent) => [agent.id, agent])),
    [agentList.data],
  );
  const counts = unreadCounts(items, snoozed);
  usePageTab({
    title: t('title'),
    icon: <Inbox strokeWidth={1.75} />,
  });

  const rows = visibleItems(items, { filter, snoozed, showRead });
  const caughtUp = seeded && (rows.length === 0 || (counts[filter] === 0 && !showRead));
  const selected =
    rows.find((item) => item.id === store.selectedId) ?? (wide ? rows[0] : undefined);
  const readHidden = visibleItems(items, { filter, snoozed }).filter((item) => item.read).length;

  const open = (item: InboxItem) => {
    store.markRead(item.id);
    void navigate(item.href);
  };
  const toggleRead = (item: InboxItem) => store.markRead(item.id, !item.read);
  const snooze = (item: InboxItem) => {
    store.snooze(item.id);
    toast({
      title: t('snoozed.title'),
      description: item.title,
      action: { label: t('common:actions.undo'), onClick: () => store.unsnooze(item.id) },
    });
  };
  const select = (item: InboxItem) => (wide || previewInPanel ? store.select(item.id) : open(item));

  useInboxKeys({
    onMove: (step) => {
      const next = stepSelection(
        rows.map((item) => item.id),
        selected?.id,
        step,
      );
      if (!next) return;
      store.select(next);
      document.querySelector(`[data-inbox-id="${next}"]`)?.scrollIntoView({ block: 'nearest' });
    },
    onToggleRead: () => selected && toggleRead(selected),
    onOpen: () => selected && open(selected),
    onChoose: (index) => {
      if (selected?.kind !== 'decision' || store.decisions[selected.id]) return;
      const choice = (['approve', 'deny'] as const)[index];
      if (choice) store.decide(selected.id, choice);
    },
  });

  const ready = seeded && agentList.status === 'ready';

  return (
    <Page>
      <PageHeader
        title={t('title')}
        icon={<Inbox strokeWidth={1.75} />}
        count={ready ? counts.all : undefined}
        actions={
          <Button
            variant="ghost"
            size="sm"
            icon={<CheckCheck strokeWidth={1.75} />}
            disabled={!counts[filter]}
            onClick={store.markAllRead}
          >
            {t('markAllRead')}
          </Button>
        }
        tabs={
          <Tabs
            label={t('filtersLabel')}
            value={filter}
            onValueChange={(value) => store.setFilter(value as typeof filter)}
            items={FILTERS.map((value) => ({
              value,
              label: t(`filters.${value}`),
              count: counts[value] || undefined,
            }))}
          />
        }
      />
      <div ref={bodyRef} className="flex min-h-0 flex-1">
        {isUnavailable(source) ? (
          <ComingSoon fill />
        ) : !ready ? (
          <InboxSkeleton />
        ) : caughtUp ? (
          <CaughtUp
            spec={agents.get('nova')?.mascot}
            readCount={readHidden}
            onShowRead={() => store.setShowRead(true)}
          />
        ) : (
          <>
            <div
              className={
                wide
                  ? 'flex w-[420px] shrink-0 flex-col border-r border-line'
                  : 'flex flex-1 flex-col'
              }
            >
              <InboxList
                items={rows}
                agents={agents}
                selectedId={selected?.id}
                onSelect={select}
                onToggleRead={toggleRead}
                onSnooze={snooze}
                onOpen={open}
              />
            </div>
            {wide && selected ? (
              <InboxPreview
                item={selected}
                agent={selected.agentId ? agents.get(selected.agentId) : undefined}
                onToggleRead={() => toggleRead(selected)}
                onSnooze={() => snooze(selected)}
                onOpen={() => open(selected)}
              />
            ) : null}
          </>
        )}
      </div>
      {ready && !caughtUp && previewInPanel && selected ? (
        <RightPanelContent>
          <InboxPreview
            compact
            item={selected}
            agent={selected.agentId ? agents.get(selected.agentId) : undefined}
            onToggleRead={() => toggleRead(selected)}
            onSnooze={() => snooze(selected)}
            onOpen={() => open(selected)}
          />
        </RightPanelContent>
      ) : null}
    </Page>
  );
}
