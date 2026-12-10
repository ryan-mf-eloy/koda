import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import type { AgentTemplate } from '@/domain';
import { toast } from '@/design-system/primitives';
import type { TemplateInput } from '../lib/creation';
import { useTemplatesStore } from '../store/templates-store';

/** Saves a template and confirms with a toast that opens the Templates tab. */
export function useSaveTemplate(): (input: TemplateInput) => AgentTemplate {
  const { t } = useTranslation('agents');
  const navigate = useNavigate();
  const save = useTemplatesStore((state) => state.save);
  return (input) => {
    const template = save(input);
    toast({
      tone: 'success',
      title: t('templates.savedToast', { name: template.name }),
      action: {
        label: t('templates.viewTemplates'),
        onClick: () => void navigate('/agents?tab=templates'),
      },
    });
    return template;
  };
}
