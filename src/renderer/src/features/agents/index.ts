import { Bot, Plus, Settings2 } from 'lucide-react';
import { conceptIcons } from '@/design-system/icons';
import type { Command, FeatureManifest } from '@/shared/feature';
import en from './i18n/en.json';
import ptBR from './i18n/pt-BR.json';
import { routes } from './routes';
import { useSkillsStore } from './store/skills-store';

export { AgentHomePanel, type AgentHomePanelProps } from './home/AgentHomePanel';
export { ArtifactViewer, type ArtifactViewerProps } from './artifacts/viewer/ArtifactViewer';
export { ArtifactViewerHost } from './artifacts/viewer/ArtifactViewerHost';
export {
  closeArtifactViewer,
  openArtifact,
  type OpenArtifactOptions,
} from './artifacts/viewer/viewer-store';
export { ArtifactThumbnail } from './artifacts/ArtifactThumbnail';

const teamCommands: Command[] = [
  ['nova', 'Nova'],
  ['rune', 'Rune'],
  ['echo', 'Echo'],
  ['juno', 'Juno'],
  ['pixel', 'Pixel'],
  ['sage', 'Sage'],
  ['bolt', 'Bolt'],
].map(([id, name]) => ({
  id: `agents.configure.${id}`,
  titleKey: `commands.configure.${id}`,
  group: 'actions',
  icon: Settings2,
  keywords: [name!, 'agent', 'settings', 'configure'],
  run: ({ navigate }) => navigate(`/agents/${id}`),
}));

export const agentsFeature: FeatureManifest = {
  id: 'agents',
  routes,
  locales: { en, 'pt-BR': ptBR },
  commands: [
    {
      id: 'agents.go',
      titleKey: 'commands.go',
      group: 'navigation',
      icon: Bot,
      keywords: ['agents', 'team', 'mascots'],
      run: ({ navigate }) => navigate('/agents'),
    },
    {
      id: 'agents.new',
      titleKey: 'commands.new',
      group: 'create',
      icon: Plus,
      keywords: ['agent', 'create', 'add', 'template'],
      run: ({ navigate }) => navigate('/agents/new'),
    },
    {
      id: 'agents.templates',
      titleKey: 'commands.templates',
      group: 'navigation',
      icon: Bot,
      keywords: ['templates', 'saved', 'reuse', 'my templates'],
      run: ({ navigate }) => navigate('/agents?tab=templates'),
    },
    {
      id: 'agents.skills',
      titleKey: 'commands.skills',
      group: 'navigation',
      icon: conceptIcons.skill,
      keywords: ['skills', 'library', 'abilities', 'playbook'],
      run: ({ navigate }) => navigate('/agents/skills'),
    },
    {
      id: 'agents.newSkill',
      titleKey: 'commands.newSkill',
      group: 'create',
      icon: conceptIcons.skill,
      keywords: ['skill', 'create', 'library'],
      run: ({ navigate }) => {
        navigate('/agents/skills');
        useSkillsStore.getState().openNew({ scope: 'global' });
      },
    },
    ...teamCommands,
  ],
};
