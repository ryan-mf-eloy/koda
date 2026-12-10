import { FileDiff } from 'lucide-react';
import { Link as RouterLink } from 'react-router';
import { Badge, Link } from '@/design-system/primitives';
import { useScrollFocusable } from '@/shared/hooks/use-scroll-focusable';
import { BlockCard, BlockCardHeader } from '../BlockCard';
import type { BlockContext, BlockOf } from '../types';
import { useBlocksT } from '../use-blocks-t';
import { DiffHunkView } from './DiffHunkView';
import { useChangesHref } from './use-changes-href';

const statusTone = {
  modified: 'info',
  added: 'success',
  deleted: 'danger',
  renamed: 'neutral',
} as const;

export interface DiffBlockProps {
  block: BlockOf<'diff'>;
  context?: BlockContext;
}

/** A file's unified diff: header with path, status and counts, then hunks. */
export function DiffBlock({ block, context }: DiffBlockProps) {
  const { t } = useBlocksT();
  const [scrollRef, scrollTabIndex] = useScrollFocusable<HTMLDivElement>();
  const { file } = block;
  const changesHref = useChangesHref(context?.conversationId);

  return (
    <BlockCard>
      <BlockCardHeader
        icon={<FileDiff strokeWidth={1.75} />}
        title={
          <span className="font-mono font-normal text-fg-secondary" title={file.path}>
            {file.previousPath ? `${file.previousPath} → ` : null}
            {file.path}
          </span>
        }
        meta={
          <span className="flex items-center gap-2 font-mono">
            <Badge tone={statusTone[file.status]} size="sm">
              {t(`diff.status.${file.status}`)}
            </Badge>
            <span className="text-success">+{file.added}</span>
            <span className="-ml-1 text-danger">−{file.removed}</span>
          </span>
        }
        actions={
          changesHref ? (
            <Link variant="muted" asChild className="px-1.5 text-xs">
              <RouterLink to={changesHref}>{t('diff.openInChanges')}</RouterLink>
            </Link>
          ) : null
        }
      />
      <div
        ref={scrollRef}
        tabIndex={scrollTabIndex}
        className="overflow-x-auto py-1 font-mono [font-feature-settings:normal] text-xs leading-5 [font-variant-ligatures:none] focus-visible:-outline-offset-2"
        role="region"
        aria-label={t('diff.label', { path: file.path })}
      >
        <div className="grid w-max min-w-full">
          {file.hunks.map((hunk, index) => (
            <DiffHunkView key={index} hunk={hunk} />
          ))}
        </div>
      </div>
    </BlockCard>
  );
}
