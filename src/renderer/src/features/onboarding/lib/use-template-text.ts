import { useTranslation } from 'react-i18next';
import type { AgentTemplate } from '@/domain';

/**
 * A template's name and role in the current language. The copy lives with the agent catalog
 * (`agents:catalog.<id>`); the served text is the fallback for templates it does not list.
 */
export function useTemplateText() {
  const { t } = useTranslation('agents');
  return {
    name: (template: Pick<AgentTemplate, 'id' | 'name'>) =>
      t(`catalog.${template.id}.name`, { defaultValue: template.name }),
    role: (template: Pick<AgentTemplate, 'id' | 'role'>) =>
      t(`catalog.${template.id}.role`, { defaultValue: template.role }),
  };
}
