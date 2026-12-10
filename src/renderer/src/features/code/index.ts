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
      keywords: ['git', 'diff', 'commit', 'acme/web', 'changes'],
      run: ({ navigate }) => navigate('/code/acme-web/changes/wt-checkout'),
    },
    {
      id: 'code.pulls',
      titleKey: 'commands.pulls',
      group: 'navigation',
      icon: GitPullRequest,
      keywords: ['pr', 'pull request', 'review', 'acme/web'],
      run: ({ navigate }) => navigate('/code/acme-web/pulls'),
    },
    {
      id: 'code.issues',
      titleKey: 'commands.issues',
      group: 'navigation',
      icon: CircleDot,
      keywords: ['bugs', 'tickets', 'acme/web'],
      run: ({ navigate }) => navigate('/code/acme-web/issues'),
    },
    {
      id: 'code.pipelines',
      titleKey: 'commands.pipelines',
      group: 'navigation',
      icon: CirclePlay,
      keywords: ['ci', 'cd', 'build', 'actions', 'acme/web'],
      run: ({ navigate }) => navigate('/code/acme-web/pipelines'),
    },
    {
      id: 'code.terminal',
      titleKey: 'commands.terminal',
      group: 'navigation',
      icon: SquareTerminal,
      keywords: ['shell', 'console', 'acme/web'],
      run: ({ navigate }) => navigate('/code/acme-web/terminal'),
    },
    {
      id: 'code.new-pr',
      titleKey: 'commands.newPr',
      group: 'create',
      icon: GitPullRequestCreateArrow,
      keywords: ['pr', 'pull request', 'commit', 'push'],
      run: ({ navigate }) => navigate('/code/acme-web/changes/wt-checkout'),
    },
  ],
};
