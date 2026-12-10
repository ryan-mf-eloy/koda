import { Settings2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import type { Agent, PermissionMode, ReasoningEffort } from '@/domain';
import { Button, SegmentedControl, Select, Skeleton, Switch } from '@/design-system/primitives';
import { ModelIcon } from '@/design-system/brands';
import { services, useResource } from '@/services';
import { useAgentsStore } from '../store/agents-store';
import { efforts } from '../lib/effort';
import { permissionModes } from '../lib/permissions';

export interface HomeSettingsTabProps {
  agent: Agent;
}

/** Quick switches that apply immediately; the full editor holds everything else. */
export function HomeSettingsTab({ agent }: HomeSettingsTabProps) {
  const { t } = useTranslation('agents');
  const save = useAgentsStore((state) => state.save);
  const providers = useResource(() => services.providers.list(), []);
  const patch = (next: Partial<Agent>) => save({ ...agent, ...next });

  const modelOptions = (providers.data ?? [])
    .filter((provider) => provider.status === 'connected')
    .flatMap((provider) =>
      provider.models
        .filter((model) => model.enabled)
        .map((model) => ({
          value: `${provider.id}::${model.id}`,
          label: model.name,
          icon: <ModelIcon model={model.id} provider={provider.brand} size={14} label={null} />,
        })),
    );

  return (
    <div className="flex flex-col gap-4 px-1">
      <label className="flex flex-col gap-1.5">
        <span className="text-xs font-medium text-fg-secondary">{t('model.model')}</span>
        {providers.status !== 'ready' ? (
          <Skeleton className="h-control-md" />
        ) : (
          <Select
            value={`${agent.providerId}::${agent.modelId}`}
            onValueChange={(value) => {
              const [providerId, modelId] = value.split('::');
              patch({ providerId, modelId });
            }}
            options={modelOptions}
          />
        )}
      </label>

      <div className="flex flex-col gap-1.5">
        <span className="text-xs font-medium text-fg-secondary">{t('model.effort')}</span>
        <SegmentedControl<ReasoningEffort>
          size="sm"
          fullWidth
          value={agent.effort}
          onValueChange={(effort) => patch({ effort })}
          options={efforts.map((value) => ({ value, label: t(`model.efforts.${value}.label`) }))}
        />
      </div>

      <label className="flex flex-col gap-1.5">
        <span className="text-xs font-medium text-fg-secondary">{t('permissions.mode')}</span>
        <Select<PermissionMode>
          value={agent.permissions.mode}
          onValueChange={(mode) => patch({ permissions: { ...agent.permissions, mode } })}
          options={permissionModes.map((mode) => ({
            value: mode,
            label: t(`permissions.modes.${mode}.label`),
            description: t(`permissions.modes.${mode}.short`),
          }))}
        />
      </label>

      <div className="flex items-center justify-between gap-3 rounded-lg border border-line bg-surface px-3 py-2.5">
        <div className="flex min-w-0 flex-col">
          <span className="text-sm">{t('memory.enabled')}</span>
          <span className="text-xs text-fg-muted">
            {t('memory.count', { count: agent.memory.length })}
          </span>
        </div>
        <Switch
          checked={agent.memoryEnabled}
          onCheckedChange={(memoryEnabled) => patch({ memoryEnabled })}
          aria-label={t('memory.enabled')}
        />
      </div>

      <Button asChild variant="secondary" icon={<Settings2 strokeWidth={1.75} />}>
        <Link to={`/agents/${agent.id}`}>{t('home.openSettings')}</Link>
      </Button>
    </div>
  );
}
