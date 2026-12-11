import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DataLayerProvider } from '@/services';
import { setDataLayerForTests } from '@/services/data/runtime';
import { createHarness, type Harness } from '@/services/data/test-harness';
import { usePreferences } from '@/shared/preferences';
import { OnboardingPage } from './OnboardingPage';

let harness: Harness;

function Where() {
  return <p data-testid="where">{useLocation().pathname}</p>;
}

function start(params = 'live=off') {
  harness = createHarness({ target: 'web', params });
  setDataLayerForTests(harness.layer);
  render(
    <DataLayerProvider layer={harness.layer}>
      <MemoryRouter initialEntries={['/welcome']}>
        <Routes>
          <Route path="/welcome" element={<OnboardingPage />} />
          <Route path="*" element={<Where />} />
        </Routes>
      </MemoryRouter>
    </DataLayerProvider>,
  );
}

const flush = () => act(() => vi.advanceTimersByTimeAsync(0));
const user = () => userEvent.setup({ advanceTimers: vi.advanceTimersByTime });

async function toConnectStep() {
  await flush();
  await user().click(screen.getByRole('button', { name: 'welcome.start' }));
  await flush();
}

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  usePreferences.setState({ reduceMotion: true });
});

afterEach(() => {
  setDataLayerForTests(undefined);
  vi.useRealTimers();
});

describe('onboarding vault branch (L26 §4.1)', () => {
  it('L26 AC 16: with the vault unavailable the passphrase card comes before any key field', async () => {
    start('live=off&vault=unavailable');
    await toConnectStep();
    expect(screen.getByText('vault.title')).toBeInTheDocument();
    expect(screen.queryByRole('radio', { name: /anthropic/i })).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/connect.keyLabel/)).not.toBeInTheDocument();

    await user().click(screen.getByRole('button', { name: 'connect.later' }));
    expect(screen.getByText('vault_later_permissions')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'continue' })).toBeEnabled();
    expect(harness.callsTo('vault.setup')).toHaveLength(0);
  });

  it('L26 AC 16: a passphrase sets the vault up, then the key fields show', async () => {
    start('live=off&vault=unavailable');
    await toConnectStep();
    const [field, confirm] = screen.getAllByLabelText(/vault\.(passphrase|confirm)/);
    if (!field || !confirm) throw new Error('passphrase fields missing');
    await user().type(field, 'correct horse battery');
    await user().type(confirm, 'correct horse battery');
    await user().click(screen.getByRole('button', { name: 'vault.set' }));
    await flush();
    const [call] = harness.callsTo('vault.setup');
    expect(call?.input).toMatchObject({ method: 'passphrase' });
    expect(screen.queryByText('vault.title')).not.toBeInTheDocument();
  });

  it('L26 AC 16: an uninitialized vault with a keyring is set up with safe-storage', async () => {
    start('live=off&vault=uninitialized');
    await toConnectStep();
    await flush();
    const [call] = harness.callsTo('vault.setup');
    expect(call?.input).toMatchObject({ method: 'safe-storage' });
    expect(screen.queryByText('vault.title')).not.toBeInTheDocument();
  });
});

describe('onboarding commands (L26 §5.9)', () => {
  it('Skip completes onboarding as skipped and lands on the returned route', async () => {
    start();
    await flush();
    await user().click(screen.getByRole('button', { name: 'skip' }));
    await flush();
    const [call] = harness.callsTo('onboarding.complete');
    expect(call?.input).toMatchObject({ skipped: true });
    expect(screen.getByTestId('where')).toHaveTextContent('/');
  });

  it('leaving the team step creates the picked starters once per run', async () => {
    start();
    await toConnectStep();
    await user().click(screen.getByRole('button', { name: 'connect.later' }));
    await flush();
    await user().click(screen.getByRole('button', { name: /team\.continue/ }));
    await flush();
    await user().click(screen.getByRole('button', { name: 'common:actions.back' }));
    await flush();
    await user().click(screen.getByRole('button', { name: /team\.continue/ }));
    await flush();
    const calls = harness.callsTo('onboarding.createTeam');
    expect(calls).toHaveLength(2);
    const [first, second] = calls.map((c) => c.input as { idempotencyKey: string });
    expect(first?.idempotencyKey).toBe(second?.idempotencyKey);
    expect(calls[0]?.input).toMatchObject({
      starters: [{ id: 'lead' }, { id: 'builder' }, { id: 'reviewer' }],
    });
  });

  it('Open Koda completes onboarding and opens the landing it returns', async () => {
    start();
    await toConnectStep();
    await user().click(screen.getByRole('button', { name: 'connect.later' }));
    await flush();
    await user().click(screen.getByRole('button', { name: /team\.continue/ }));
    await flush();
    await user().click(screen.getByRole('button', { name: 'continue' }));
    await flush();
    await user().click(screen.getByRole('button', { name: 'ready.open' }));
    await flush();
    const [call] = harness.callsTo('onboarding.complete');
    expect(call?.input).toMatchObject({ skipped: false });
    expect(screen.getByTestId('where').textContent).toMatch(/^\/chat\//);
  });
});
