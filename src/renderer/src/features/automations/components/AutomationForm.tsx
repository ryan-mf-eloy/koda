import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import type { Agent } from '@/domain';
import { Field, Input } from '@/design-system/primitives';
import { loadConversationViews, loadProviderViews, useResource } from '@/services';
import { cn } from '@/shared/lib/cn';
import type { AutomationDraft } from '../lib/draft';
import { AdvancedFields } from './AdvancedFields';
import { AgentPicker } from './AgentPicker';
import { DestinationFields } from './DestinationFields';
import { FormSection } from './FormSection';
import { PromptField } from './PromptField';
import { useAgentSkills } from './use-agent-skills';
import { WhenFields } from './WhenFields';

export interface AutomationFormProps {
  draft: AutomationDraft;
  onChange: (patch: Partial<AutomationDraft>) => void;
  agents: Agent[];
  /** Used for the generated webhook URL. */
  automationId: string;
  className?: string;
}

/** Name, then When · Who · What · Where, then Advanced. Used by the detail page and the dialog. */
export function AutomationForm({
  draft,
  onChange,
  agents,
  automationId,
  className,
}: AutomationFormProps) {
  const { t } = useTranslation('automations');
  const id = useId();
  const extras = useResource(
    () => Promise.all([loadConversationViews(), loadProviderViews().catch(() => [])]),
    [],
  );
  const [conversations, providers] = extras.data ?? [[], []];
  const agent = agents.find((item) => item.id === draft.agentId);
  const skills = useAgentSkills(agent);

  return (
    <div className={cn('flex flex-col gap-7', className)}>
      <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] gap-3">
        <Field label={t('form.name')} htmlFor={`${id}-name`}>
          <Input
            id={`${id}-name`}
            value={draft.name}
            onChange={(event) => onChange({ name: event.target.value })}
            placeholder={t('newDialog.untitled')}
          />
        </Field>
        <Field label={t('form.description')} htmlFor={`${id}-description`}>
          <Input
            id={`${id}-description`}
            value={draft.description}
            onChange={(event) => onChange({ description: event.target.value })}
            placeholder={t('form.descriptionPlaceholder')}
          />
        </Field>
      </div>
      <FormSection step={1} title={t('form.when')}>
        <WhenFields draft={draft} automationId={automationId} onChange={onChange} />
      </FormSection>
      <FormSection step={2} title={t('form.who')}>
        <AgentPicker
          agents={agents}
          value={draft.agentId}
          onChange={(agentId) => onChange({ agentId })}
        />
        <p className="text-xs text-fg-muted">{t('form.agentHint')}</p>
      </FormSection>
      <FormSection step={3} title={t('form.what')}>
        <PromptField
          value={draft.prompt}
          onChange={(prompt) => onChange({ prompt })}
          agents={agents}
          skills={skills}
        />
      </FormSection>
      <FormSection step={4} title={t('form.where')}>
        <DestinationFields
          value={draft.destination}
          conversations={conversations}
          onChange={(destination) => onChange({ destination })}
        />
      </FormSection>
      <AdvancedFields value={draft} providers={providers} agent={agent} onChange={onChange} />
    </div>
  );
}
