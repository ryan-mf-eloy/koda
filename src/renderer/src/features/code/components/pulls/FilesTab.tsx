import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { PullRequest } from '@/domain';
import { cn } from '@/shared/lib/cn';
import { buildFileTree, type FileTreeNode } from '../../lib/file-tree';
import { prKey } from '../../store/review-store';
import { useChangesStore } from '../../store/changes-store';
import { ChangeNotes } from '../changes/ChangeNotes';
import { DiffViewer } from '../diff/DiffViewer';
import { DiffStat } from '../shared/DiffStat';
import { FileIcon } from '../shared/FileIcon';
import { ReviewThread } from './ReviewThread';
import type { DiffFile } from '@/domain';

export interface FilesTabProps {
  pr: PullRequest;
  userName: string;
}

/** File tree + the shared diff viewer, with review threads inline. */
export function FilesTab({ pr, userName }: FilesTabProps) {
  const { t } = useTranslation('code');
  const key = prKey(pr.repoId, pr.number);
  const scope = `pr:${key}`;
  const [selected, setSelected] = useState(pr.files[0]?.path);
  const notes = useChangesStore((s) => s.notes[scope]);
  const addNote = useChangesStore((s) => s.addNote);
  const file = pr.files.find((f) => f.path === selected) ?? pr.files[0];
  const index = file ? pr.files.indexOf(file) : -1;
  const tree = buildFileTree(pr.files, (f) => f.path);

  if (!file) return <p className="p-6 text-sm text-fg-muted">{t('pulls.noFiles')}</p>;

  return (
    <div className="flex min-h-0 flex-1">
      <nav
        aria-label={t('pulls.files')}
        className="w-64 shrink-0 overflow-y-auto border-r border-line p-1.5"
      >
        <TreeNodes nodes={tree} depth={0} selected={file.path} onSelect={setSelected} />
      </nav>
      <DiffViewer
        key={file.path}
        className="flex-1"
        file={file}
        cacheKey={`${key}:${file.path}`}
        userName={userName}
        onPrev={index > 0 ? () => setSelected(pr.files[index - 1]?.path) : undefined}
        onNext={
          index < pr.files.length - 1 ? () => setSelected(pr.files[index + 1]?.path) : undefined
        }
        renderNotes={(side, line) => {
          const threads =
            side === 'new'
              ? pr.comments.filter((c) => c.path === file.path && c.line === line)
              : [];
          const mine = (notes ?? []).filter(
            (n) => n.path === file.path && n.side === side && n.line === line,
          );
          if (threads.length === 0 && mine.length === 0) return null;
          return (
            <>
              {threads.map((thread) => (
                <ReviewThread
                  key={thread.id}
                  thread={thread}
                  cacheKey={`${key}:${file.path}`}
                  userName={userName}
                />
              ))}
              {mine.length ? (
                <ChangeNotes scope={scope} notes={mine} agentName={pr.author.name} />
              ) : null}
            </>
          );
        }}
        onAddNote={(side, line, body) =>
          addNote(scope, {
            id: `note-${Date.now()}`,
            author: { name: userName, kind: 'human' },
            at: new Date().toISOString(),
            body,
            path: file.path,
            line,
            side,
          })
        }
      />
    </div>
  );
}

interface TreeNodesProps {
  nodes: FileTreeNode<DiffFile>[];
  depth: number;
  selected: string;
  onSelect: (path: string) => void;
}

function TreeNodes({ nodes, depth, selected, onSelect }: TreeNodesProps) {
  return (
    <>
      {nodes.map((node) =>
        node.kind === 'dir' ? (
          <div key={node.path}>
            <div
              className="flex h-7 items-center truncate text-xs text-fg-muted"
              style={{ paddingLeft: 8 + depth * 12 }}
            >
              {node.name}
            </div>
            <TreeNodes
              nodes={node.children}
              depth={depth + 1}
              selected={selected}
              onSelect={onSelect}
            />
          </div>
        ) : (
          <button
            key={node.path}
            type="button"
            onClick={() => onSelect(node.path)}
            aria-current={node.path === selected || undefined}
            className={cn(
              'flex h-7 w-full items-center gap-2 rounded-md pr-2 text-left text-sm',
              node.path === selected ? 'bg-selected text-fg' : 'text-fg-secondary hover:bg-hover',
            )}
            style={{ paddingLeft: 8 + depth * 12 }}
          >
            <FileIcon path={node.path} />
            <span className="min-w-0 flex-1 truncate">{node.name}</span>
            <DiffStat added={node.item.added} removed={node.item.removed} />
          </button>
        ),
      )}
    </>
  );
}
