import { MessageSquare, SquarePen } from 'lucide-react';
import { openQuickSearch } from '@/features/search';
import type { FeatureManifest } from '@/shared/feature';
import en from './i18n/en.json';
import ptBR from './i18n/pt-BR.json';
import { routes } from './routes';

export {
  ContextUsagePanel,
  type ContextUsagePanelProps,
} from './components/context/ContextUsagePanel';
export {
  summarizeContext,
  formatTokenCount,
  type ContextSummary,
  type ContextState,
} from './lib/context-usage';

export { ExternalMarkdownLink } from './components/blocks/text/MarkdownLink';
export { NewChannelForm } from './components/NewChannelForm';
export { NewSessionForm } from './components/NewSessionForm';
export { splitMentions, type MentionSegment, type MentionTarget } from './lib/mentions';

export const chatFeature: FeatureManifest = {
  id: 'chat',
  routes: routes,
  locales: { en, 'pt-BR': ptBR },
  commands: [
    {
      id: 'chat.go',
      titleKey: 'commands.goToChat',
      group: 'navigation',
      icon: MessageSquare,
      keywords: ['chat', 'messages', 'dm'],
      run: () => openQuickSearch('navigate', 'conversations'),
    },
    {
      id: 'chat.new',
      titleKey: 'commands.newChat',
      group: 'create',
      icon: SquarePen,
      keywords: ['chat', 'message', 'conversation', 'talk'],
      shortcut: ['mod', 'N'],
      run: () => openQuickSearch('new-chat'),
    },
  ],
};
