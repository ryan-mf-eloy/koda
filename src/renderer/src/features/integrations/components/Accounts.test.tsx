import { TooltipProvider } from '@/design-system/primitives';
import { render, screen, waitFor, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, afterEach, it, expect, vi } from 'vitest';
import { initI18n } from '@/shared/i18n';
import type { AccountView } from '@/services/integrations';
import en from '../i18n/en.json';
import ptBR from '../i18n/pt-BR.json';
import { changeIntegration } from '../lib/commands';
import { HostGrants } from './HostGrants';
import { ActivitySection } from './ActivitySection';
import { ConnectionProgress } from './ConnectionProgress';
import { AccountDetails } from './AccountDetails';
import type { CatalogueItem } from '@/services/integrations';

vi.mock('../lib/commands', () => ({ changeIntegration: vi.fn() }));
vi.mock('@/services/data/hooks', () => ({
  useCommand: () => ({ run: vi.fn() }),
  useQuery: (path: string) => ({
    status: 'ready',
    data:
      path === 'integrations.listActivity'
        ? {
            items: [
              {
                id: 'iac_one',
                action: { key: 'integrations.core.check' },
                at: '2026-01-04T00:00:00Z',
                result: 'pending',
              },
            ],
          }
        : { methods: [] },
  }),
}));
const account: AccountView = {
  id: 'acc_one',
  name: 'Acme',
  handle: '@work',
  status: 'connected',
  connectedAt: '2026-01-04T00:00:00Z',
  method: 'token',
  agentIds: [],
  isDefault: true,
  allowOnHosts: false,
  apiCredentialSet: false,
  apiScopes: [],
};
const integration: CatalogueItem = {
  id: 'linear',
  name: 'Linear',
  brand: 'linear',
  category: 'project',
  description: '',
  accounts: [account],
  status: 'connected',
  scopes: [],
  agentIds: [],
  kind: 'remote-mcp',
  multiAccount: true,
  delivery: 'M5',
  verification: 'verified',
  available: true,
};
beforeEach(() => {
  vi.clearAllMocks();
  initI18n({ integrations: { en, 'pt-BR': ptBR } }, 'en');
});
afterEach(cleanup);

it('L16 AC 39: sends the single-use host challenge only after a deliberate confirmation', async () => {
  const user = userEvent.setup();
  vi.mocked(changeIntegration).mockResolvedValueOnce({
    confirmationRequired: true,
    challenge: 'one-use',
    message: { key: 'integrations.core.allow' },
  });
  render(<HostGrants id="linear" account={account} />);
  await user.click(screen.getByRole('switch'));
  expect(changeIntegration).toHaveBeenCalledExactlyOnceWith('integrations.setAllowOnHosts', {
    id: 'linear',
    accountId: 'acc_one',
    allow: true,
  });
  await user.click(await screen.findByRole('button', { name: 'Allow on hosts' }));
  await waitFor(() =>
    expect(changeIntegration).toHaveBeenLastCalledWith('integrations.setAllowOnHosts', {
      id: 'linear',
      accountId: 'acc_one',
      allow: true,
      challenge: 'one-use',
    }),
  );
});
it('L16 AC 31: acknowledges an owed manual revocation without an account', async () => {
  render(
    <HostGrants
      id="linear"
      owed={[
        {
          id: 'ihg_one',
          hostId: 'hst_one',
          accountLabel: 'Acme',
          integrationId: 'linear',
          kind: 'copy',
          status: 'revoke_owed',
          revocation: 'manual',
          revokeUrl: 'https://example.org/rotate',
        },
      ]}
    />,
  );
  expect(screen.getByRole('link').getAttribute('href')).toBe('https://example.org/rotate');
  await userEvent.click(screen.getByRole('button', { name: 'I revoked it' }));
  expect(changeIntegration).toHaveBeenCalledExactlyOnceWith(
    'integrations.confirmHostGrantRevoked',
    { grantId: 'ihg_one' },
  );
});
it('L16 AC 37: checks the correct account and lists tools beyond enabled scopes', async () => {
  render(
    <AccountDetails
      account={{ ...account, uncoveredTools: ['admin.write'] }}
      integration={integration}
    />,
  );
  expect(screen.getByText(/admin.write/)).toBeTruthy();
  await userEvent.click(screen.getByRole('button', { name: 'Check connection' }));
  expect(changeIntegration).toHaveBeenCalledWith('integrations.checkAccount', {
    accountId: 'acc_one',
    id: 'linear',
  });
});
it('L16 AC 13: translates activity without assuming an agent', () => {
  initI18n({ integrations: { en, 'pt-BR': ptBR } }, 'pt-BR');
  render(
    <TooltipProvider>
      <ActivitySection integration={integration} agents={[]} />
    </TooltipProvider>,
  );
  expect(screen.getByText('Verificar conexão')).toBeTruthy();
});
it('L16 AC 36: device panel names the verified host and rejects unsafe destinations', () => {
  const panel = (verificationUri: string) => (
    <ConnectionProgress
      flowId="test-flow"
      brand="github"
      name="GitHub"
      event={{
        state: 'awaiting-user',
        deviceCode: { verificationUri, userCode: 'XXXX-XXXX', expiresAt: '2026-01-01T00:00:00Z' },
      }}
    />
  );
  const { rerender } = render(panel('https://example.org/device'));
  expect(screen.getByRole('link', { name: 'Open example.org' })).toBeTruthy();
  rerender(panel('file:///tmp/example'));
  expect(screen.queryByRole('link')).toBeNull();
});
