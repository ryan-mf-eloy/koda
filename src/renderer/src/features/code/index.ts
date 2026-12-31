import {
  CircleDot,
  CirclePlay,
  FileDiff,
  GitPullRequest,
  GitPullRequestCreateArrow,
  SquareTerminal,
} from 'lucide-react';
import type { FeatureManifest } from '@/shared/feature';
import en from './i18n/en.json';
import ptBR from './i18n/pt-BR.json';
import { routes } from './routes';

export { ProjectDialogs, ProjectMenuItems, type ProjectDialog } from './projects/ProjectControls';
export { RuntimeTerminal, type RuntimeTerminalProps } from './terminal/RuntimeTerminal';
export { LogView } from './shared/LogView';
export { FixChecks } from './shared/FixChecks';
export { AddProjectDialog } from './projects/AddProjectDialog';
export { GitProfileSubmenu } from './shared/GitProfileSubmenu';

export const codeFeature: FeatureManifest = {
  id: 'code',
  routes: routes,
  locales: { en, 'pt-BR': ptBR },
  commands: [
    {
      id: 'code.changes',
      titleKey: 'commands.changes',
      group: 'navigation',
      icon: FileDiff,
      keywords: ['git', 'diff', 'commit', 'changes'],
      run: ({ navigate }) => navigate('/code?view=changes'),
    },
    {
      id: 'code.pulls',
      titleKey: 'commands.pulls',
      group: 'navigation',
      icon: GitPullRequest,
      keywords: ['pr', 'pull request', 'review'],
      run: ({ navigate }) => navigate('/code?view=pulls'),
    },
    {
      id: 'code.issues',
      titleKey: 'commands.issues',
      group: 'navigation',
      icon: CircleDot,
      keywords: ['bugs', 'tickets'],
      run: ({ navigate }) => navigate('/code?view=issues'),
    },
    {
      id: 'code.pipelines',
      titleKey: 'commands.pipelines',
      group: 'navigation',
      icon: CirclePlay,
      keywords: ['ci', 'cd', 'build', 'actions'],
      run: ({ navigate }) => navigate('/code?view=pipelines'),
    },
    {
      id: 'code.terminal',
      titleKey: 'commands.terminal',
      group: 'navigation',
      icon: SquareTerminal,
      keywords: ['shell', 'console'],
      run: ({ navigate }) => navigate('/code?view=terminal'),
    },
    {
      id: 'code.new-pr',
      titleKey: 'commands.newPr',
      group: 'create',
      icon: GitPullRequestCreateArrow,
      keywords: ['pr', 'pull request', 'commit', 'push'],
      run: ({ navigate }) => navigate('/code?view=changes'),
    },
  ],
};
