import { Bot } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router';
import { Button, EmptyState, Page, PageBody, Skeleton } from '@/design-system/primitives';
import { Mascot } from '@/design-system/mascots';
import { usePageTab } from '@/shared/layout';
import { useAgent } from '../store/use-agents';
import { AgentEditor } from './AgentEditor';

export function AgentEditorPage() {
  const { t } = useTranslation('agents');
  const { agentId = '' } = useParams();
  const agent = useAgent(agentId);
  usePageTab({
    title: agent.data?.name ?? t('title'),
    icon: agent.data ? (
      <Mascot spec={agent.data.mascot} size="xs" animated={false} />
    ) : (
      <Bot strokeWidth={1.75} />
    ),
  });

  if (agent.status === 'loading') {
    return (
      <Page>
        <div className="flex h-20 items-center gap-4 border-b border-line px-6">
          <Skeleton className="size-10 rounded-full" />
          <Skeleton className="h-5 w-40" />
        </div>
        <div className="flex gap-8 p-6">
          <Skeleton lines={8} className="w-48" />
          <Skeleton lines={10} className="max-w-[720px] flex-1" />
        </div>
      </Page>
    );
  }

  if (!agent.data) {
    return (
      <Page>
        <PageBody>
          <EmptyState
            icon={
              <Mascot
                spec={{ seed: agentId, shape: 'bean', hue: 'iris', accessory: 'none' }}
                mood="error"
                size="2xl"
              />
            }
            title={t('editor.notFound')}
            description={t('editor.notFoundHint')}
            action={
              <Button asChild variant="primary">
                <Link to="/agents">{t('editor.backToAgents')}</Link>
              </Button>
            }
          />
        </PageBody>
      </Page>
    );
  }

  return <AgentEditor key={agent.data.id} agent={agent.data} />;
}
