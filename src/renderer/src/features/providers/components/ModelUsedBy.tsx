import { ChevronRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import type { ID } from '@/domain';
import { AgentAvatar } from '@/design-system/mascots';
import { useProviders, type DefaultRole } from '../store';
import { roleLabel } from '@/shared/lib/role-label';

export interface ModelUsedByProps {
  modelId: ID;
}

const roles: DefaultRole[] = ['chat', 'coding', 'fast', 'title'];

/** Agents running on this model, and the default roles it fills. */
export function ModelUsedBy({ modelId }: ModelUsedByProps) {
  const { t } = useTranslation('providers');
  const allAgents = useProviders((state) => state.agents);
  const agents = allAgents.filter((agent) => agent.modelId === modelId);
  const defaults = useProviders((state) => state.defaults);
  const roleNames = roles
    .filter((role) => defaults[role] === modelId)
    .map((role) => t(`defaults.roles.${role}.title`));

  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-xs font-medium text-fg-secondary">{t('drawer.usedBy')}</h3>
      {agents.length === 0 && roleNames.length === 0 ? (
        <p className="rounded-lg border border-dashed border-line px-3 py-4 text-center text-xs text-fg-muted">
          {t('drawer.unused')}
        </p>
      ) : null}
      {agents.length ? (
        <ul className="flex flex-col">
          {agents.map((agent) => (
            <li key={agent.id}>
              <Link
                to={`/agents/${agent.id}`}
                className="-mx-2 flex h-10 items-center gap-2.5 rounded-md px-2 text-sm transition-colors hover:bg-hover"
              >
                <AgentAvatar agent={agent} size="sm" animated={false} />
                <span className="font-medium">{agent.name}</span>
                <span className="min-w-0 flex-1 truncate text-xs text-fg-muted">
                  {roleLabel(agent.role)}
                </span>
                <ChevronRight strokeWidth={1.75} className="size-3.5 text-fg-muted" />
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
      {roleNames.length ? (
        <p className="text-xs text-fg-muted">
          {t('drawer.defaultFor', { roles: roleNames.join(', ') })}
        </p>
      ) : null}
    </section>
  );
}
