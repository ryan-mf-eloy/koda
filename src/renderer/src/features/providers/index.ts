import { CirclePlus, Cpu } from 'lucide-react';
import type { FeatureManifest } from '@/shared/feature';
import en from './i18n/en.json';
import ptBR from './i18n/pt-BR.json';
import { routes } from './routes';
import { useProviders } from './store';

export const providersFeature: FeatureManifest = {
  id: 'providers',
  routes: routes,
  locales: { en, 'pt-BR': ptBR },
  commands: [
    {
      id: 'providers.go',
      titleKey: 'commands.go',
      group: 'navigation',
      icon: Cpu,
      keywords: ['models', 'providers', 'anthropic', 'openai', 'ollama', 'api key'],
      run: ({ navigate }) => navigate('/providers'),
    },
    {
      id: 'providers.add',
      titleKey: 'commands.add',
      group: 'create',
      icon: CirclePlus,
      keywords: ['provider', 'api key', 'model', 'connect'],
      run: ({ navigate }) => {
        navigate('/providers');
        useProviders.getState().setAddOpen(true);
      },
    },
  ],
};

export { useUsageLabel } from './lib/use-usage-label';
export { resolveModelEffort, useModelEfforts } from './lib/effort';
export { useKeyInput } from './lib/key-input';

export { HostCliNote } from './runtimes/HostCliNote';
export { RuntimeList } from './runtimes/RuntimeList';
export { SubscriptionChoice, useSubscription } from './runtimes/SubscriptionChoice';

export { usePermissionGate } from './runtimes/use-permission-gate';
export {
  useRuntimePolicy,
  type RuntimePolicy,
  type RuntimeTarget,
  type Enforcement,
} from './runtimes/use-runtime-policy';
export { RuntimeGuarantee, GuaranteeRows, RuntimeIdentity } from './runtimes/RuntimeGuarantee';

export { ModelCredential } from './runtimes/ModelCredential';

export { SessionWarning, ApprovalWarning, SidebarWarning } from './runtimes/SessionWarning';
