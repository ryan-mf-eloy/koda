import { List, ListTree } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { FileChange } from '@/domain';
import { ConfirmDialog, IconButton } from '@/design-system/primitives';
import type { WorktreeChanges } from '../../hooks/use-worktree-changes';
import { useChangesStore } from '../../store/changes-store';
import { FileSection } from './FileSection';

export interface FileListProps {
  worktreeId: string;
  changes: WorktreeChanges;
  selectedPath?: string;
  onSelect: (path: string) => void;
}

/** Staged and unstaged sections with a list/tree toggle. */
export function FileList({ worktreeId, changes, selectedPath, onSelect }: FileListProps) {
  const { t } = useTranslation('code');
  const view = useChangesStore((s) => s.fileView);
  const setFileView = useChangesStore((s) => s.setFileView);
  const setStaged = useChangesStore((s) => s.setStaged);
  const discard = useChangesStore((s) => s.discard);
  const [discarding, setDiscarding] = useState<FileChange | null>(null);

  const toggle = (change: FileChange) => setStaged(worktreeId, [change.path], !change.staged);
  const total = changes.staged.length + changes.unstaged.length;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex h-9 shrink-0 items-center gap-1 pr-2 pl-3">
        <span className="text-xs font-medium text-fg-secondary">
          {t('changes.files', { count: total })}
        </span>
        <span className="flex-1" />
        <IconButton
          size="sm"
          label={t('changes.listView')}
          active={view === 'list'}
          aria-pressed={view === 'list'}
          onClick={() => setFileView('list')}
        >
          <List strokeWidth={1.75} />
        </IconButton>
        <IconButton
          size="sm"
          label={t('changes.treeView')}
          active={view === 'tree'}
          aria-pressed={view === 'tree'}
          onClick={() => setFileView('tree')}
        >
          <ListTree strokeWidth={1.75} />
        </IconButton>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-2">
        <FileSection
          title={t('changes.staged')}
          changes={changes.staged}
          view={view}
          selectedPath={selectedPath}
          bulkLabel={t('changes.unstageAll')}
          bulkAction="unstage"
          onBulk={() =>
            setStaged(
              worktreeId,
              changes.staged.map((c) => c.path),
              false,
            )
          }
          onSelect={onSelect}
          onToggleStage={toggle}
          onDiscard={setDiscarding}
        />
        <FileSection
          title={t('changes.unstaged')}
          changes={changes.unstaged}
          view={view}
          selectedPath={selectedPath}
          bulkLabel={t('changes.stageAll')}
          bulkAction="stage"
          onBulk={() =>
            setStaged(
              worktreeId,
              changes.unstaged.map((c) => c.path),
              true,
            )
          }
          onSelect={onSelect}
          onToggleStage={toggle}
          onDiscard={setDiscarding}
        />
      </div>
      <ConfirmDialog
        open={discarding !== null}
        onOpenChange={(open) => !open && setDiscarding(null)}
        title={t('changes.discardTitle')}
        description={t('changes.discardDescription', { path: discarding?.path ?? '' })}
        confirmLabel={t('changes.discard')}
        cancelLabel={t('common:actions.cancel')}
        onConfirm={() => {
          if (discarding) discard(worktreeId, discarding.path);
          setDiscarding(null);
        }}
      />
    </div>
  );
}
