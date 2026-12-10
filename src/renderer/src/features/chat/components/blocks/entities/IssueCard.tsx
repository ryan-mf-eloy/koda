import { CircleDot, MessageSquare } from 'lucide-react';
import { Link } from 'react-router';
import { BrandIcon } from '@/design-system/brands';
import { Badge, Tag } from '@/design-system/primitives';
import { services, useResource } from '@/services';
import { BlockCard } from '../BlockCard';
import { useBlocksT } from '../use-blocks-t';
import { EntitySkeleton, EntityUnavailable } from './EntityState';

export interface IssueCardProps {
  repoId: string;
  number: number;
}

/** Issue reference: source glyph, number, title, labels. */
export function IssueCard({ repoId, number }: IssueCardProps) {
  const { t } = useBlocksT();
  const resource = useResource(() => services.code.issue(repoId, number), [repoId, number]);

  if (resource.status === 'loading') return <EntitySkeleton label={t('entity.loading')} />;
  const issue = resource.data;
  if (!issue)
    return <EntityUnavailable text={t('entity.issueUnavailable', { repo: repoId, number })} />;

  return (
    <BlockCard
      narrow
      className="flex items-start gap-3 p-3 transition-colors duration-(--duration-fast) hover:border-line-strong hover:bg-raised"
    >
      <span className="relative mt-0.5 shrink-0">
        <CircleDot
          strokeWidth={1.75}
          aria-hidden
          className={issue.state === 'open' ? 'size-4 text-success' : 'size-4 text-ai'}
        />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <Link
          to={`/code/${issue.repoId}/issues`}
          className="flex min-w-0 items-baseline gap-2 outline-none after:absolute after:inset-0 after:rounded-lg focus-visible:after:ring-2 focus-visible:after:ring-line-strong"
        >
          <span className="shrink-0 font-mono text-xs text-fg-muted">#{issue.number}</span>
          <span className="truncate text-sm font-medium text-fg">{issue.title}</span>
        </Link>
        <div className="flex flex-wrap items-center gap-1.5 text-xs text-fg-muted">
          <BrandIcon brand={issue.source} size={12} label={null} />
          <Badge size="sm" tone={issue.state === 'open' ? 'success' : 'ai'}>
            {t(`issue.state.${issue.state}`)}
          </Badge>
          {issue.labels.map((label) => (
            <Tag key={label.name} hue={label.hue} size="sm">
              {label.name}
            </Tag>
          ))}
          {issue.comments.length > 0 ? (
            <span className="ml-auto flex items-center gap-1 tabular">
              <MessageSquare strokeWidth={1.75} className="size-3" aria-hidden />
              {issue.comments.length}
            </span>
          ) : null}
        </div>
      </div>
    </BlockCard>
  );
}
