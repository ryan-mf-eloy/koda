import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import type { AgentTemplate } from '@/domain';
import { services, useResource, type Resource } from '@/services';

/** i18n key segment for a catalog id (ids may hold characters i18next treats as separators). */
const keyOf = (id: string) => id.replace(/[^a-zA-Z0-9_-]/g, '_');

/** Agent templates with their name, role and description in the current language. */
export function useTemplates(): Resource<AgentTemplate[]> {
  const { t } = useTranslation('agents');
  const resource = useResource(() => services.agents.templates(), []);
  return useMemo(() => {
    if (resource.status !== 'ready') return resource;
    return {
      ...resource,
      data: resource.data.map((template) => {
        const base = `catalog.${keyOf(template.id)}`;
        return {
          ...template,
          name: t(`${base}.name`, { defaultValue: template.name }),
          role: t(`${base}.role`, { defaultValue: template.role }),
          description: t(`${base}.description`, { defaultValue: template.description }),
        };
      }),
    };
  }, [resource, t]);
}
