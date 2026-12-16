import { render, screen, waitFor, act, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, afterEach, it, expect, vi } from 'vitest';
import { initI18n } from '@/shared/i18n';
import { useIntegrations } from '../store';
import { ConnectDialog } from './ConnectDialog';
import en from '../i18n/en.json';
import ptBR from '../i18n/pt-BR.json';
import type { FrameHandler } from '@/services/data/streams';

const api = vi.hoisted(() => ({
  run: vi.fn(),
  open: vi.fn(),
  listen: vi.fn(),
  unsubscribe: vi.fn(),
  refresh: vi.fn(),
  refetch: vi.fn(async () => {}),
}));
vi.mock('@/services/data/hooks', () => ({
  runCommand: api.run,
  useCommand: () => ({ run: api.run }),
  useQuery: () => ({
    status: 'ready',
    data: [
      { type: 'device', available: true },
      {
        type: 'token',
        available: true,
        fields: [
          {
            name: 'token',
            label: { key: 'integrations.connect.apiKey' },
            secret: true,
            required: true,
          },
        ],
      },
    ],
  }),
  useConnection: () => ({ capabilities: null }),
  useDataLayer: () => ({ subscribeStream: api.listen }),
}));
vi.mock('@/services/integrations', () => ({
  useIntegrationViews: () => ({
    status: 'ready',
    data: [
      { id: 'github', name: 'GitHub', brand: 'github', accounts: [], available: true, scopes: [] },
    ],
    refetch: api.refetch,
  }),
}));
vi.mock('@/services/agents', () => ({ useAgentViews: () => ({ status: 'ready', data: [] }) }));
vi.mock('../lib/connection', () => ({
  openConnection: api.open,
  supported: () => true,
  httpsLink: () => undefined,
}));
vi.mock('../lib/commands', () => ({ refreshIntegrations: api.refresh, setMembers: vi.fn() }));
beforeEach(() => {
  vi.clearAllMocks();
  initI18n({ integrations: { en, 'pt-BR': ptBR } }, 'en');
  api.run.mockResolvedValue({ ok: true });
  api.listen.mockReturnValue(api.unsubscribe);
  useIntegrations.getState().openConnect('github');
});
afterEach(cleanup);

it('L16 AC 38: cancelling before start resolves cancels the late flow without subscribing', async () => {
  let resolve: ((flow: { flowId: string }) => void) | undefined;
  api.open.mockReturnValueOnce(
    new Promise((done) => {
      resolve = done;
    }),
  );
  const user = userEvent.setup();
  render(<ConnectDialog />);
  await user.click(screen.getByRole('button', { name: 'Continue with GitHub' }));
  expect(api.open).toHaveBeenCalledOnce();
  await user.keyboard('{Escape}');
  await waitFor(() => expect(useIntegrations.getState().connectId).toBeNull());
  await act(async () => {
    resolve?.({ flowId: 'delayed-flow' });
  });
  expect(api.run).toHaveBeenCalledWith('integrations.cancelConnect', { flowId: 'delayed-flow' });
  expect(api.listen).not.toHaveBeenCalled();
});
it('L16 AC 3: duplicate notice comes from the completed stream and never triggers a second sign-in', async () => {
  api.open.mockResolvedValueOnce({ flowId: 'completed-flow' });
  const user = userEvent.setup();
  render(<ConnectDialog />);
  await user.click(screen.getByRole('radio', { name: 'API token' }));
  await user.type(screen.getByLabelText('API key'), 'canary');
  expect(JSON.stringify(useIntegrations.getState())).not.toContain('canary');
  await user.click(screen.getByRole('button', { name: 'Continue with GitHub' }));
  await waitFor(() => expect(api.listen).toHaveBeenCalled());
  const receive = api.listen.mock.calls.at(-1)?.[2] as FrameHandler;
  await act(async () => {
    await receive({
      type: 'items',
      items: [
        { state: 'completed', accountId: 'acc_one', notice: { key: 'integrations.core.copied' } },
      ],
      cursor: 2,
    });
  });
  expect(screen.getByText('Copied')).toBeTruthy();
  expect(api.refresh).toHaveBeenCalledOnce();
  expect(api.open).toHaveBeenCalledOnce();
  expect(screen.queryByDisplayValue('canary')).toBeNull();
});
