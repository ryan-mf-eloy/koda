import { Workflow, CalendarPlus } from 'lucide-react';
import type { FeatureManifest } from '@/shared/feature';
import en from './i18n/en.json';
import ptBR from './i18n/pt-BR.json';
import { routes } from './routes';
import { useAutomationsView } from './store/view-store';

export { useTriggerLabel, type Triggered } from './components/use-trigger-label';

export const automationsFeature: FeatureManifest = {
  id: 'automations',
  routes: routes,
  locales: { en, 'pt-BR': ptBR },
  commands: [
    {
      id: 'automations.go',
      titleKey: 'commands.go',
      group: 'navigation',
      icon: Workflow,
      keywords: ['routines', 'schedule', 'cron', 'automações'],
      run: ({ navigate }) => navigate('/automations'),
    },
    {
      id: 'automations.new',
      titleKey: 'commands.new',
      group: 'create',
      icon: CalendarPlus,
      keywords: ['automation', 'schedule', 'routine', 'automação'],
      run: ({ navigate }) => {
        navigate('/automations');
        useAutomationsView.getState().setNewOpen(true);
      },
    },
  ],
};
