import { FolderGit2, Plus } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router';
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
        {projects.data?.map((repo) => (
          <Link
            key={repo.id}
            className="flex items-center gap-2 rounded-md px-3 py-2 hover:bg-hover"
            to={`/code/${repo.id}${suffix}`}
          >
            {icon}
            <span className="truncate">
              {repo.owner}/{repo.name}
            </span>
          </Link>
        ))}
      </div>
      {open && <AddProjectDialog onClose={() => setOpen(false)} />}
    </Page>
  );
}
