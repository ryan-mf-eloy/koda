import { Blocks, ServerCog } from 'lucide-react';
import type { FeatureManifest } from '@/shared/feature';
import en from './i18n/en.json';
import ptBR from './i18n/pt-BR.json';
import { routes } from './routes';
import { useIntegrations } from './store';

export { AllowOnHosts } from './components/AllowOnHosts';
export { McpAgentSwitch } from './components/mcp/McpAgentSwitch';
export { McpRuntimes } from './components/mcp/McpRuntimes';
export { McpImportReview } from './components/mcp/McpImportReview';
export { integrationHref } from './lib/deep-link';

export const integrationsFeature: FeatureManifest = {
  id: 'integrations',
  routes: routes,
  locales: { en, 'pt-BR': ptBR },
  commands: [
    {
      id: 'integrations.go',
      titleKey: 'commands.go',
      group: 'navigation',
      icon: Blocks,
      keywords: ['integrations', 'tools', 'connect', 'github', 'slack'],
      run: ({ navigate }) => navigate('/integrations'),
    },
    {
      id: 'integrations.addMcp',
      titleKey: 'commands.addMcp',
      group: 'create',
      icon: ServerCog,
      keywords: ['mcp', 'server', 'tools'],
      run: ({ navigate }) => {
        navigate('/integrations');
        useIntegrations.getState().setMcpDialogOpen(true);
      },
    },
  ],
};
