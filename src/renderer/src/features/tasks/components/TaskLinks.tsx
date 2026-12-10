import { CircleDot, GitPullRequest, Link2, MessageSquare } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import type { Task } from '@/domain';

export interface TaskLinksProps {
  links: Task['links'];
}

const icons = {
  'pull-request': GitPullRequest,
  conversation: MessageSquare,
  issue: CircleDot,
  url: Link2,
} as const;

/** Pull request / conversation / issue chips that jump to the linked place. */
export function TaskLinks({ links }: TaskLinksProps) {
  const { t } = useTranslation('tasks');
  if (links.length === 0) return <p className="text-sm text-fg-faint">{t('drawer.noLinks')}</p>;
  return (
    <ul className="flex flex-wrap gap-1.5">
      {links.map((link) => {
        const Icon = icons[link.kind];
        return (
          <li key={`${link.kind}:${link.href}`}>
            <Link
              to={link.href}
              className="inline-flex h-control-sm items-center gap-1.5 rounded-md border border-line bg-surface px-2 text-xs text-fg-secondary transition-colors duration-(--duration-fast) outline-none hover:border-line-strong hover:text-fg focus-visible:outline-2 focus-visible:outline-ring"
            >
              <Icon strokeWidth={1.75} className="size-3.5 text-fg-muted" aria-hidden />
              <span className="sr-only">{t(`links.${link.kind}`)}: </span>
              {link.label}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
