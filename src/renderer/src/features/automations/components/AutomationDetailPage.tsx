import { ArrowLeft, Play, Workflow } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams } from 'react-router';
import {
  Button,
  ComingSoon,
  EmptyState,
  IconButton,
  Page,
  PageBody,
  PageHeader,
  Skeleton,
  toast,
} from '@/design-system/primitives';
import { AgentAvatar } from '@/design-system/mascots';
import { RightPanelContent, usePageTab } from '@/shared/layout';
import { useAutomationsStore } from '../store/automations-store';
import { AutomationEditor } from './AutomationEditor';
import { AutomationMenu } from './AutomationMenu';
import { AutomationSwitch } from './AutomationSwitch';
import { AutomationsSkeleton } from './AutomationsSkeleton';
import { AutomationsSidePanel } from './AutomationsSidePanel';
import { AutomationSummary } from './AutomationSummary';
import { useAutomationsData } from './use-automations-data';
import { useTriggerLabel } from './use-trigger-label';

/** `/automations/:automationId` — configuration on the left, runs on the right. */
export function AutomationDetailPage() {
  const { t } = useTranslation('automations');
  const navigate = useNavigate();
  const { automationId } = useParams<{ automationId: string }>();
  const { ready, unavailable, agents, agentMap } = useAutomationsData();
  const automations = useAutomationsStore((state) => state.automations);
  const runNow = useAutomationsStore((state) => state.runNow);
  const triggerLabel = useTriggerLabel();
  const automation = automations.find((item) => item.id === automationId);
  const agent = automation ? agentMap.get(automation.agentId ?? '') : undefined;
  const running = automation?.runs.some((run) => run.status === 'running') ?? false;

  usePageTab({
    title: automation?.name ?? t('title'),
    icon: <Workflow strokeWidth={1.75} />,
    state: running ? 'working' : undefined,
  });

  const back = (
    <IconButton
      label={t('detail.back')}
      size="sm"
      onClick={() => navigate('/automations')}
      className="-ml-1.5"
    >
      <ArrowLeft strokeWidth={1.75} />
    </IconButton>
  );

  if (unavailable) {
    return (
      <Page>
        <PageHeader title={t('title')} icon={back} />
        <ComingSoon fill />
      </Page>
    );
  }

  if (!ready) {
    return (
      <Page>
        <PageHeader title={<Skeleton className="h-4 w-40" />} icon={back} />
        <PageBody>
          <AutomationsSkeleton />
        </PageBody>
      </Page>
    );
  }

  if (!automation) {
    return (
      <Page>
        <PageHeader title={t('title')} icon={back} />
        <EmptyState
          className="flex-1"
          title={t('detail.notFound')}
          description={t('detail.notFoundHint')}
          action={<Button onClick={() => navigate('/automations')}>{t('detail.back')}</Button>}
        />
      </Page>
    );
  }

  return (
    <Page>
      <PageHeader
        icon={back}
        title={automation.name}
        description={
          <span className="inline-flex items-center gap-1.5">
            {agent ? (
              <AgentAvatar
                agent={agent}
                size="sm"
                showStatus={false}
                animated={false}
                label={null}
              />
            ) : null}
            {agent?.name} · {triggerLabel(automation)}
          </span>
        }
        actions={
          <>
            <AutomationSwitch automation={automation} className="mr-2" />
            <Button
              size="sm"
              variant="secondary"
              icon={<Play strokeWidth={1.75} />}
              loading={running}
              disabled={running}
              onClick={() => {
                if (runNow(automation.id))
                  toast({ title: t('toast.runStarted', { name: automation.name }) });
              }}
            >
              {t('menu.runNow')}
            </Button>
            <AutomationMenu automation={automation} showEdit={false} />
          </>
        }
      />
      <PageBody>
        <AutomationEditor key={automation.id} automation={automation} agents={agents} />
      </PageBody>
      <RightPanelContent>
        <AutomationSummary automation={automation} agents={agents} />
        <AutomationsSidePanel automations={[automation]} single />
      </RightPanelContent>
    </Page>
  );
}
