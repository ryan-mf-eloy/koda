import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { KodaError } from '@koda/contracts/errors';
import { TooltipProvider } from '@/design-system/primitives';
import { DataLayerProvider } from '@/services';
import type * as TargetModule from '@/services/target';
import { setDataLayerForTests } from '@/services/data/runtime';
import {
  createHarness,
  fixtureId,
  wrapClient,
  type Harness,
  type HarnessOptions,
} from '@/services/data/test-harness';
import { initI18n } from '@/shared/i18n';
import { RightPanelProvider } from '@/shared/layout';
import en from '../i18n/en.json';
import ptBR from '../i18n/pt-BR.json';
import { resetChatStore } from '../store/chat-store';
import { ChatPage } from './ChatPage';

/**
 * The chat on a real Core (the desktop build): nothing the Core does not serve is made up. The
 * legacy fixtures are gone (`isLegacyUnavailable`), the context meter waits for M4, attach and
 * dictation say "Coming soon", and a Core without `messages.list` shows "Coming soon", not "lost".
 */

vi.mock('@/services/target', async (original) => ({
  ...(await original<typeof TargetModule>()),
  KODA_TARGET: 'desktop',
}));
vi.mock('@/services/demo', () => ({ ON_MOCK_CORE: false }));

initI18n({ chat: { en, 'pt-BR': ptBR } }, 'en');

let harness: Harness;
const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const id = fixtureId('cnv', 'dm-nova');

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  resetChatStore();
});
afterEach(() => {
  setDataLayerForTests(undefined);
  vi.useRealTimers();
});

async function open(client?: HarnessOptions['client']) {
  harness = createHarness({ target: 'desktop', params: 'live=off', ...(client ? { client } : {}) });
  setDataLayerForTests(harness.layer);
  render(
    <TooltipProvider>
      <DataLayerProvider layer={harness.layer}>
        <RightPanelProvider>
          <MemoryRouter initialEntries={[`/chat/${id}`]}>
            <Routes>
              <Route path="/chat/:conversationId" element={<ChatPage />} />
            </Routes>
          </MemoryRouter>
        </RightPanelProvider>
      </DataLayerProvider>
    </TooltipProvider>,
  );
  await advance(300);
}

describe('the chat on the desktop build (AGENTS.md rule 12)', () => {
  it('opens a conversation by its Core id with no fixture data behind it', async () => {
    await open();
    expect(await screen.findByRole('textbox', { name: /Message/ })).toBeInTheDocument();
    expect(screen.queryByText('Conversation not found')).toBeNull();
  });

  it('shows no context meter until the Core serves one (M4)', async () => {
    await open();
    await screen.findByRole('textbox', { name: /Message/ });
    expect(screen.queryByRole('button', { name: /of context used/ })).toBeNull();
  });

  it('attach and dictation say "Coming soon"', async () => {
    await open();
    await screen.findByRole('textbox', { name: /Message/ });
    expect(screen.getByRole('button', { name: /Dictation/ })).toBeDisabled();
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Add files and more' }), {
      button: 0,
      ctrlKey: false,
    });
    const upload = await screen.findByRole('menuitem', { name: /Upload file/ });
    expect(upload).toHaveAttribute('aria-disabled', 'true');
    expect(upload).toHaveTextContent('Coming soon');
  });

  it('a Core that serves no messages.list shows "Coming soon"', async () => {
    await open((core) =>
      wrapClient(core.client, (path, call) =>
        path === 'messages.list' ? () => Promise.reject(new KodaError('rpc.not_found')) : call,
      ),
    );
    expect(await screen.findByText('Coming soon')).toBeInTheDocument();
    expect(screen.queryByText('Conversation not found')).toBeNull();
  });
});
