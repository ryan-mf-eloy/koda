import { ArrowLeft, Settings2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import {
  ComingSoon,
  IconButton,
  Page,
  PageBody,
  PageHeader,
  Tabs,
} from '@/design-system/primitives';
import { isUnavailable } from '@/services';
import { usePageTab } from '@/shared/layout';
import { useTaskData } from '../../store/use-task-data';
import { AutomationsTab } from '../automations/AutomationsTab';
import { LabelsTab } from '../labels/LabelsTab';
import { StatusesTab } from '../statuses/StatusesTab';
import { useWorkflowTab, workflowTabs, type WorkflowTab } from './use-workflow-tab';
import { WorkflowSkeleton } from './WorkflowSkeleton';

/** `/tasks/workflow`: how the team's tasks move — states, labels and automations. */
export function WorkflowPage() {
  const { t } = useTranslation('tasks');
  const navigate = useNavigate();
  usePageTab({ title: t('workflow.title'), icon: <Settings2 strokeWidth={1.75} /> });
  const data = useTaskData();
  const [tab, setTab] = useWorkflowTab();
  const ready = data.status === 'ready';

  return (
    <Page>
      <PageHeader
        title={t('workflow.title')}
        icon={
          <IconButton
            label={t('workflow.back')}
            size="sm"
            onClick={() => navigate('/tasks')}
            className="-ml-1.5"
          >
            <ArrowLeft strokeWidth={1.75} />
          </IconButton>
        }
        description={t('workflow.description')}
        tabs={
          <Tabs
            value={tab}
            onValueChange={(value) => setTab(value as WorkflowTab)}
            label={t('workflow.tabs.label')}
            items={workflowTabs.map((value) => ({
              value,
              label: t(`workflow.tabs.${value}`),
            }))}
          />
        }
      />
      <PageBody className="max-w-190 pt-8 pb-16">
        <div role="tabpanel" aria-label={t(`workflow.tabs.${tab}`)}>
          {isUnavailable(data) ? (
            <ComingSoon />
          ) : !ready ? (
            <WorkflowSkeleton />
          ) : tab === 'statuses' ? (
            <StatusesTab />
          ) : tab === 'labels' ? (
            <LabelsTab />
          ) : (
            <AutomationsTab />
          )}
        </div>
      </PageBody>
    </Page>
  );
}
