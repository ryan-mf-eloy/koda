import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/design-system/primitives';
import { DataLayerProvider } from '@/services';
import { setDataLayerForTests } from '@/services/data/runtime';
import { createHarness, type Harness } from '@/services/data/test-harness';
import { initI18n } from '@/shared/i18n';
import { RightPanelProvider } from '@/shared/layout';
import en from '../i18n/en.json';
import ptBR from '../i18n/pt-BR.json';
import { resetChatStore } from '../store/chat-store';
import { ChatPage } from './ChatPage';

initI18n({ chat: { en, 'pt-BR': ptBR } }, 'en');

let harness: Harness;

beforeEach(async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  resetChatStore();
  harness = createHarness({ target: 'web', params: 'live=off' });
  setDataLayerForTests(harness.layer);
});

afterEach(() => {
  setDataLayerForTests(undefined);
  vi.useRealTimers();
});

const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

async function open(path = '/chat/dm-nova', name = 'Nova') {
  render(
    <TooltipProvider>
      <DataLayerProvider layer={harness.layer}>
        <RightPanelProvider>
          <MemoryRouter initialEntries={[path]}>
            <Routes>
              <Route path="/chat/:conversationId" element={<ChatPage />} />
            </Routes>
          </MemoryRouter>
        </RightPanelProvider>
      </DataLayerProvider>
    </TooltipProvider>,
  );
  await advance(100);
  return screen.findByRole('textbox', { name: new RegExp(`Message ${name}`) });
}

const type = async (box: HTMLElement, text: string, key = '{Enter}') => {
  const user = userEvent.setup({ advanceTimers: (ms) => vi.advanceTimersByTime(ms) });
  await user.click(box);
  await user.keyboard(`${text}${key}`);
};

// Fake timers drive the mock Core's simulated latency, so no case waits on the wall clock; what
// is left is CPU: each case renders the whole chat page and streams a reply. On a slow Windows
// runner that took 2 to 5 s a case (CI at 9987529: the first, which also pays the cold module
// load, crossed Vitest's 5 s default). A larger budget, assertions unchanged.
describe('chat on the Core (L06 §9, L30 §5.9 row 13)', { timeout: 30_000 }, () => {
  it('Enter sends through sessions.send and the reply streams in', async () => {
    const box = await open();
    await type(box, 'fixture:textReply');
    await advance(20_000);
    expect(harness.callsTo('sessions.send').at(-1)?.input).toMatchObject({
      text: 'fixture:textReply',
      delivery: 'queue',
    });
    expect(await screen.findByText('Hello! How can I help?')).toBeInTheDocument();
    expect(box).toHaveValue('');
    expect(screen.getByRole('button', { name: 'Send' })).toBeInTheDocument();
  });

  it('while a reply runs the send button is Stop; Stop ends the run', async () => {
    const box = await open();
    await type(box, 'fixture:longReply');
    await advance(2_500);
    const stop = await screen.findByRole('button', { name: 'Stop' });
    fireEvent.click(stop);
    await advance(200);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Send' })).toBeInTheDocument());
    expect(harness.callsTo('runs.stop')).toHaveLength(1);
  });

  it('a message typed while a reply runs waits above the composer and can be removed', async () => {
    const box = await open();
    await type(box, 'fixture:longReply');
    await advance(1_000);
    await type(box, 'and then this');
    await advance(100);
    const queued = await screen.findByText('and then this');
    expect(screen.getByText('Queued')).toBeInTheDocument();
    const row = queued.closest('div') as HTMLElement;
    fireEvent.click(
      within(row.parentElement as HTMLElement).getByRole('button', { name: 'Remove' }),
    );
    await advance(100);
    expect(harness.callsTo('runs.removeQueued')).toHaveLength(1);
    await waitFor(() => expect(screen.queryByText('and then this')).toBeNull());
  });

  it('⌘↵ steers a running reply (delivery steer)', async () => {
    const box = await open();
    await type(box, 'fixture:longReply');
    await advance(1_000);
    await type(box, 'change of plan', '{Control>}{Enter}{/Control}');
    await advance(100);
    expect(harness.callsTo('sessions.send').at(-1)?.input).toMatchObject({
      text: 'change of plan',
      delivery: 'steer',
    });
  });

  it('an approval waits in the pending card; Allow once lets the run finish', async () => {
    const box = await open('/chat/dm-sage', 'Sage');
    await type(box, 'fixture:writeNeedsApproval');
    await advance(6_000);
    const card = await screen.findByLabelText(/Sage needs a decision/);
    expect(within(card).getByText('Allow write_file?')).toBeInTheDocument();
    expect(within(card).getByText(/Expires in/)).toBeInTheDocument();
    fireEvent.click(within(card).getByRole('button', { name: 'Answer' }));
    fireEvent.click(await screen.findByRole('button', { name: /Allow once/ }));
    await advance(30_000);
    expect(await screen.findByText('Done: notes.md is written.')).toBeInTheDocument();
    expect(harness.callsTo('approvals.answer').at(-1)?.input).toMatchObject({
      answer: 'allow-once',
    });
  });

  it('a paused run shows its state with Resume and Stop', async () => {
    const box = await open();
    await type(box, 'fixture:longReply');
    await advance(2_000);
    const active = await harness.client.runs.listActive({});
    const run = active.items[0];
    if (!run) throw new Error('no run');
    await harness.client.runs.pause({ runId: run.id });
    await advance(200);
    const banner = await screen.findByRole('status');
    expect(banner).toHaveTextContent('This run is paused');
    fireEvent.click(within(banner).getByRole('button', { name: 'Resume' }));
    await advance(200);
    expect(harness.callsTo('runs.resume')).toHaveLength(1);
  });

  it('retrying a message that is not the last asks first, then calls runs.retry', async () => {
    const box = await open();
    await type(box, 'fixture:textReply');
    await advance(20_000);
    await screen.findByText('Hello! How can I help?');
    // The newest agent message retries at once; an older one is confirmed.
    const retries = screen.getAllByRole('button', { name: 'Retry' });
    fireEvent.click(retries[0] as HTMLElement);
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Retry from this message?')).toBeInTheDocument();
    expect(harness.callsTo('runs.retry')).toHaveLength(0);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Retry' }));
    await advance(100);
    expect(harness.callsTo('runs.retry')).toHaveLength(1);
  });

  it('a conversation the Core does not know is "not found"', async () => {
    render(
      <TooltipProvider>
        <DataLayerProvider layer={harness.layer}>
          <MemoryRouter initialEntries={['/chat/nope']}>
            <Routes>
              <Route path="/chat/:conversationId" element={<ChatPage />} />
            </Routes>
          </MemoryRouter>
        </DataLayerProvider>
      </TooltipProvider>,
    );
    await advance(200);
    expect(await screen.findByText('Conversation not found')).toBeInTheDocument();
  });
});
