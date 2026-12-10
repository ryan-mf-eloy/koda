import { Download, LayoutGrid, List, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router';
import type { Artifact } from '@/domain';
import {
  EmptyState,
  IconButton,
  SegmentedControl,
  Timestamp,
  toast,
} from '@/design-system/primitives';
import { Mascot } from '@/design-system/mascots';
import { cn } from '@/shared/lib/cn';
import { formatBytes } from '@/shared/lib/format';
import { useDraft } from '../store/draft-context';
import { ArtifactKindIcon } from '../common/ArtifactKindIcon';
import { ArtifactDrawer } from './ArtifactDrawer';
import { SectionFrame } from './SectionFrame';

export function ArtifactsSection() {
  const { t } = useTranslation('agents');
  const draft = useDraft((state) => state.draft);
  const set = useDraft((state) => state.set);
  const [view, setView] = useState<'grid' | 'list'>('grid');
  const [params, setParams] = useSearchParams();
  const openId = params.get('artifact');
  const open = draft.artifacts.find((artifact) => artifact.id === openId) ?? null;
  const setOpen = (artifact: Artifact | null) =>
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        if (artifact) next.set('artifact', artifact.id);
        else next.delete('artifact');
        return next;
      },
      { replace: true },
    );

  const download = (artifact: Artifact) =>
    toast({ tone: 'success', title: t('artifacts.downloaded', { name: artifact.title }) });
  const remove = (artifact: Artifact) =>
    set(
      'artifacts',
      draft.artifacts.filter((item) => item.id !== artifact.id),
    );

  return (
    <SectionFrame
      section="artifacts"
      actions={
        <SegmentedControl
          size="sm"
          value={view}
          onValueChange={setView}
          aria-label={t('artifacts.view')}
          options={[
            {
              value: 'grid',
              label: (
                <LayoutGrid
                  strokeWidth={1.75}
                  className="size-3.5"
                  aria-label={t('artifacts.grid')}
                />
              ),
            },
            {
              value: 'list',
              label: (
                <List strokeWidth={1.75} className="size-3.5" aria-label={t('artifacts.list')} />
              ),
            },
          ]}
        />
      }
    >
      {draft.artifacts.length === 0 ? (
        <EmptyState
          icon={<Mascot spec={draft.mascot} mood="idle" size="xl" />}
          title={t('artifacts.emptyTitle')}
          description={t('artifacts.emptyHint', { name: draft.name })}
        />
      ) : (
        <ul
          className={cn(
            view === 'grid'
              ? 'grid grid-cols-1 gap-3 sm:grid-cols-2'
              : 'divide-y divide-line rounded-lg border border-line bg-surface',
          )}
        >
          {draft.artifacts.map((artifact) => (
            <li
              key={artifact.id}
              className={cn(
                'group relative flex gap-3',
                view === 'grid'
                  ? 'flex-col rounded-lg border border-line bg-surface p-4 hover:border-line-strong'
                  : 'items-center px-3 py-2.5',
              )}
            >
              <button
                type="button"
                onClick={() => setOpen(artifact)}
                className={cn(
                  'flex min-w-0 flex-1 gap-3 rounded-md text-left outline-none focus-visible:outline-2 focus-visible:outline-ring',
                  view === 'grid' ? 'flex-col' : 'items-center',
                )}
              >
                <ArtifactKindIcon kind={artifact.kind} size={view === 'grid' ? 'md' : 'sm'} />
                <span className="flex min-w-0 flex-col gap-0.5">
                  <span className="truncate text-sm font-medium">{artifact.title}</span>
                  <span
                    className={cn(
                      'text-xs text-fg-muted',
                      view === 'grid' ? 'line-clamp-2' : 'truncate',
                    )}
                  >
                    {artifact.summary}
                  </span>
                </span>
              </button>
              <div
                className={cn(
                  'flex items-center gap-2 text-xs text-fg-muted tabular',
                  view === 'grid' && 'border-t border-line pt-2',
                )}
              >
                <Timestamp date={artifact.updatedAt} />
                {artifact.sizeBytes ? <span>· {formatBytes(artifact.sizeBytes)}</span> : null}
                <span className="flex-1" />
                <IconButton
                  size="sm"
                  label={t('common:actions.download')}
                  onClick={() => download(artifact)}
                >
                  <Download strokeWidth={1.75} />
                </IconButton>
                <IconButton
                  size="sm"
                  label={t('common:actions.delete')}
                  onClick={() => remove(artifact)}
                >
                  <Trash2 strokeWidth={1.75} />
                </IconButton>
              </div>
            </li>
          ))}
        </ul>
      )}
      <ArtifactDrawer artifact={open} onClose={() => setOpen(null)} onDownload={download} />
    </SectionFrame>
  );
}
