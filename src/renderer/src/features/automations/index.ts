import { CalendarPlus, Webhook, Workflow } from 'lucide-react';
import type { FeatureManifest } from '@/shared/feature';
import en from './i18n/en.json';
import ptBR from './i18n/pt-BR.json';
import { routes } from './routes';
import { useAutomationsView } from './store/view-store';

export { AuthorNote } from './components/AuthorNote';
export { AutomationSwitch } from './components/AutomationSwitch';
export { PausedNote } from './components/PausedNote';
export { storedTriggerLabel } from './components/stored-trigger-label';
export { HostOwedNote } from './components/host/HostOwedNote';
export { RoutineHost } from './components/host/RoutineHost';
export { TakeOverDialog } from './components/host/TakeOverDialog';
export { isAway } from './lib/host-install';
export { CopyField } from './components/CopyField';
export { SubscriptionDialog } from './components/SubscriptionDialog';
export { SubscriptionList } from './components/SubscriptionList';
export { SubscriptionSetup, SubscriptionStateBadge } from './components/SubscriptionSetup';
export { useTriggerLabel, type Triggered } from './components/use-trigger-label';
export { WhenFields } from './components/WhenFields';
export { useAutomationCommands } from './data/use-automation-commands';
export { offerLaunchAtLogin } from './store/login-offer';
export { newestDraft } from './data/newest-draft';
export { useAutomation } from './data/use-automations';
export {
  blankDraft,
  draftFromAutomation,
  sameDraft,
  toCreate,
  type AutomationDraft,
} from './lib/draft';
export { prepareSave, rebaseDraft } from './lib/rebase';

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
    {
      id: 'automations.newWebhook',
      titleKey: 'commands.newWebhook',
      group: 'create',
      icon: Webhook,
      keywords: ['webhook', 'automation', 'automação'],
      run: ({ navigate }) => {
        navigate('/automations');
        useAutomationsView.getState().startWith('webhook');
      },
    },
  ],
};
