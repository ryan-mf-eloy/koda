import { Settings2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import type { Agent, PermissionMode } from '@/domain';
import { Button, EffortSlider, Field, Select, Switch } from '@/design-system/primitives';
import { useAgentsStore } from '../store/agents-store';
import { permissionModes } from '../lib/permissions';
import { AgentEffortPill } from '../common/AgentEffortPill';
import { ModelPicker } from '../common/ModelPicker';
import { useEffortEnds, useEffortLabels } from '@/shared/models';

export interface HomeSettingsTabProps {
  agent: Agent;
}

/** Quick switches that apply immediately; the full editor holds everything else. */
export function HomeSettingsTab({ agent }: HomeSettingsTabProps) {
  const { t } = useTranslation('agents');
  const save = useAgentsStore((state) => state.save);
  const effortLabels = useEffortLabels();
  const ends = useEffortEnds();
  const patch = (next: Partial<Agent>) => save({ ...agent, ...next });

  return (
    <div className="flex flex-col gap-4 px-1">
      <Field label={t('model.model')}>
        <ModelPicker
          value={{ providerId: agent.providerId, modelId: agent.modelId }}
          onChange={(choice) => patch(choice)}
        />
      </Field>

      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-sm font-medium text-fg-secondary">{t('model.effort')}</span>
          <AgentEffortPill effort={agent.effort} />
        </div>
        <EffortSlider
          size="sm"
          value={agent.effort}
          onValueChange={(effort) => patch({ effort })}
          labels={effortLabels}
          aria-label={t('model.effort')}
          startLabel={ends.start}
          endLabel={ends.end}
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
