import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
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
import { selectNativeChat } from '../store/chat-fixtures';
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

async function open(client?: HarnessOptions['client'], native = false) {
  harness = createHarness({ target: 'desktop', params: 'live=off', ...(client ? { client } : {}) });
  if (native) await selectNativeChat(harness, id);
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

  it('L07 §9: shows the Core meter on desktop', async () => {
    await open(undefined, true);
    expect(await screen.findByRole('button', { name: /of context used/ })).toBeVisible();
    expect(harness.callsTo('context.usage')[0]?.input).toEqual({ conversationId: id });
  });

  it('shows no invented context meter on an older Core', async () => {
    await open((core) =>
      wrapClient(core.client, (path, call) =>
        path === 'context.usage' ? () => Promise.reject(new KodaError('rpc.not_found')) : call,
      ),
    );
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

async function rewindDialog() {
  const user = userEvent.setup({
    advanceTimers: (ms) => vi.advanceTimersByTime(ms),
    pointerEventsCheck: 0,
  });
  await harness.client.sessions.send({
    conversationId: id,
    text: 'fixture:textReply',
    uploadIds: [],
    delivery: 'queue',
  });
  await advance(20_000);
  const sent = (await screen.findByText('fixture:textReply')).closest('[data-message-id]');
  if (!(sent instanceof HTMLElement)) throw new Error('No rewind target');
  await user.click(within(sent).getByRole('button', { name: 'More' }));
  await user.click(await screen.findByRole('menuitem', { name: 'Rewind to here' }));
  const dialog = within(await screen.findByRole('dialog'));
  const restore = dialog.getByRole('checkbox', { name: 'Restore files' });
  expect(restore).not.toBeChecked();
  expect(dialog.getByText(/shell commands/)).toBeVisible();
  await user.click(restore);
  expect(harness.callsTo('sessions.rewind')).toHaveLength(0);
  return dialog;
}

describe('L06 AC 21 and 22: restore confirmation on the desktop', { timeout: 20_000 }, () => {
  it('requests a new confirmation each time the reviewed files change', async () => {
    const first = '1'.repeat(64);
    const second = '2'.repeat(64);
    const reviews = [first, second];
    const calls: unknown[] = [];
    await open((core) =>
      wrapClient(core.client, (path, call) => {
        if (path !== 'sessions.rewind') return call;
        return async (input, options) => {
          calls.push(input);
          const digest = reviews.shift();
          if (!digest) return call({ ...(input as object), files: 'keep' }, options);
          throw new KodaError('rewind.conflict', {
            params: { paths: 'notes.txt', count: 21, shown: 1, digest },
          });
        };
      }),
    );
    const dialog = await rewindDialog();
    fireEvent.click(dialog.getByRole('button', { name: 'Restore files and rewind' }));
    await advance(500);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ files: 'restore' });
    expect(calls[0]).not.toHaveProperty('force');
    expect(calls[0]).not.toHaveProperty('expectedConflictDigest');
    expect(dialog.getByText('notes.txt')).toBeVisible();
    expect(dialog.getByText(/Showing 1 of 21/)).toBeVisible();
    for (const digest of [first, second]) {
      const force = dialog.getByRole('button', { name: 'Overwrite and rewind' });
      expect(force).toBeDisabled();
      fireEvent.click(dialog.getByRole('checkbox', { name: /Overwrite all 21/ }));
      fireEvent.click(force);
      await advance(500);
      expect(calls.at(-1)).toMatchObject({
        files: 'restore',
        force: true,
        expectedConflictDigest: digest,
      });
    }
    expect(calls).toHaveLength(3);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('textbox', { name: /Message/ })).toHaveValue('fixture:textReply');
  });

  it('keeps the choice open after a missing checkpoint without retrying with force', async () => {
    await open();
    const dialog = await rewindDialog();
    fireEvent.click(dialog.getByRole('button', { name: 'Restore files and rewind' }));
    await advance(500);
    expect(harness.callsTo('sessions.rewind')).toHaveLength(1);
    expect(dialog.queryByRole('button', { name: 'Overwrite and rewind' })).toBeNull();
    fireEvent.click(dialog.getByRole('checkbox', { name: 'Restore files' }));
    fireEvent.click(dialog.getByRole('button', { name: 'Rewind to here' }));
    await advance(500);
    expect(harness.callsTo('sessions.rewind').at(-1)?.input).toMatchObject({ files: 'keep' });
    expect(harness.callsTo('sessions.rewind').at(-1)?.input).not.toHaveProperty('force');
  });
});
