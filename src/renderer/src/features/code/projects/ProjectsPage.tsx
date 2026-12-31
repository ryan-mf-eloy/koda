import { FolderGit2, Plus } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router';
import { BrandIcon } from '@/design-system/brands';
import { Button, EmptyState, Page, PageHeader } from '@/design-system/primitives';
import { useProjects } from '@/services/code';
import { usePageTab } from '@/shared/layout';
import { CodeQueryState } from '../shared/CodeQueryState';
import { AddProjectDialog } from './AddProjectDialog';

const tabs = ['pulls', 'issues', 'pipelines', 'terminal'];

export function ProjectsPage() {
  const { t } = useTranslation('code');
  const [params] = useSearchParams();
  const [open, setOpen] = useState(false);
  const projects = useProjects();
  const tab = params.get('view') ?? '';
  const suffix = tabs.includes(tab) ? '/' + tab : '';
  const icon = <FolderGit2 strokeWidth={1.75} />;
  usePageTab({ title: t('projects.title'), icon });
  return (
    <Page>
      <PageHeader
        title={t('projects.title')}
        icon={icon}
        actions={
          <Button icon={<Plus strokeWidth={1.75} />} onClick={() => setOpen(true)}>
            {t('projects.add')}
          </Button>
        }
      />
      <div className="min-h-0 flex-1 overflow-auto p-4">
        <CodeQueryState query={projects} />
        {projects.data?.length === 0 ? <EmptyState title={t('projects.empty')} /> : null}
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-3">
          {projects.data?.map((repo) => (
            <li key={repo.id}>
              <Link
                className="flex items-center gap-3 rounded-lg border border-line bg-surface p-3.5 transition-colors duration-(--duration-fast) outline-none hover:border-line-strong hover:bg-hover focus-visible:outline-2 focus-visible:outline-ring"
                to={`/code/${repo.id}${suffix}`}
              >
                <span aria-hidden className="flex size-8 shrink-0 items-center justify-center">
                  {repo.host === 'local' ? (
                    <FolderGit2 strokeWidth={1.75} className="size-5 text-fg-muted" />
                  ) : (
                    <BrandIcon brand={repo.host} size={24} label={null} color />
                  )}
                </span>
                <span className="flex min-w-0 flex-col">
                  <span className="truncate text-sm font-medium text-fg">{repo.name}</span>
                  <span className="truncate text-xs text-fg-muted">
                    {repo.owner} · {repo.defaultBranch}
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </div>
      {open && <AddProjectDialog onClose={() => setOpen(false)} />}
    </Page>
  );
}
