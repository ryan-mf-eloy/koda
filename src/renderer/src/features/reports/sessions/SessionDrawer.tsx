import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import type { Agent, Model, SessionUsageRow } from '@/domain';
import { ModelIcon } from '@/design-system/brands';
import { AgentAvatar } from '@/design-system/mascots';
import { Button, Drawer, KeyValue, Timestamp } from '@/design-system/primitives';
import { formatDuration } from '@/shared/lib/format';
import { buildSessionSteps } from '../lib/session-steps';
import { useFormatters } from '../lib/use-formatters';
import { SessionStatusBadge } from './SessionStatusBadge';
import { SessionStepList } from './SessionStepList';
import { roleLabel } from '@/shared/lib/role-label';

export interface SessionDrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  session?: SessionUsageRow;
  agent?: Agent;
  model?: Model;
}

/** Side sheet with a session's totals and its per-step token breakdown. */
export function SessionDrawer({ open, onOpenChange, session, agent, model }: SessionDrawerProps) {
  const { t } = useTranslation('reports');
  const f = useFormatters();
  const steps = session ? buildSessionSteps(session) : [];

  return (
    <Drawer
      open={open && Boolean(session)}
      onOpenChange={onOpenChange}
      width={460}
      title={session?.title}
      description={
        session
          ? t('sessions.drawer.description', { agent: agent?.name ?? session.agentId })
          : undefined
      }
      closeLabel={t('common:actions.close')}
      bodyClassName="flex flex-col gap-5"
      footer={
        agent ? (
          <Button asChild variant="secondary" size="sm">
            <Link to={`/agents/${agent.id}`}>
              {t('sessions.drawer.openAgent', { agent: agent.name })}
            </Link>
          </Button>
        ) : null
      }
    >
      {session ? (
        <>
          <div className="flex items-center gap-3 rounded-lg border border-line bg-surface p-3">
            {agent ? <AgentAvatar agent={agent} size="lg" showStatus={false} label={null} /> : null}
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <span className="text-2xl font-semibold tracking-tight text-fg tabular">
                {f.cost(session.costUsd)}
              </span>
              <span className="text-xs text-fg-muted tabular">
                {t('sessions.drawer.summary', {
                  tokens: f.tokens(session.tokens),
                  steps: steps.length,
                })}
              </span>
            </div>
            <SessionStatusBadge status={session.status} />
          </div>
          <KeyValue
            divided
            items={[
              {
                label: t('sessions.columns.agent'),
                value: agent ? `${agent.name} · ${roleLabel(agent.role)}` : session.agentId,
              },
              {
                label: t('sessions.columns.model'),
                value: (
                  <span className="inline-flex items-center gap-1.5">
                    <ModelIcon model={session.modelId} size={14} label={null} color />
                    {model?.name ?? session.modelId}
                  </span>
                ),
              },
              {
                label: t('sessions.columns.started'),
                value: <Timestamp date={session.startedAt} className="text-fg" />,
              },
              {
                label: t('sessions.columns.duration'),
                value: formatDuration(session.durationSeconds),
                mono: true,
              },
              { label: t('sessions.columns.tokens'), value: f.tokens(session.tokens), mono: true },
            ]}
          />
          <section className="flex flex-col gap-2">
            <h3 className="text-xs font-medium text-fg-muted">{t('sessions.drawer.steps')}</h3>
            <SessionStepList steps={steps} />
          </section>
        </>
      ) : null}
    </Drawer>
  );
}
