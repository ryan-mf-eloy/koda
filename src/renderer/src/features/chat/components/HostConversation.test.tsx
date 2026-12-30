import { act, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createHarness,
  fixtureId,
  installCrypto,
  type Harness,
} from '@/services/data/test-harness';
import { setDataLayerForTests } from '@/services/data/runtime';
import { initI18n } from '@/shared/i18n';
import { hostsFeature } from '@/features/hosts';
import en from '../i18n/en.json';
import ptBR from '../i18n/pt-BR.json';
import { resetChatStore } from '../store/chat-store';
import { renderChatPage } from './chat-page-fixture';

initI18n({ chat: { en, 'pt-BR': ptBR }, hosts: hostsFeature.locales }, 'en');
installCrypto();

/** L24b §9, "Host conversation header": how old the copy is, and what still waits for the host. */

const host = fixtureId('hst', 'mac-mini') as `hst_${string}`;
const key = () => crypto.randomUUID();
const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
let h: Harness;

/** Juno runs in Koda itself, the only runtime a host takes from here so far; Nova runs in a CLI. */
async function open(agent = 'juno') {
  h = createHarness({ target: 'web', params: 'live=off' });
  setDataLayerForTests(h.layer);
  const { value } = await h.core.client.conversations.create({
    ...{ kind: 'session', title: 'On the mini', hostId: host },
    agentIds: [fixtureId('agt', agent) as `agt_${string}`],
    idempotencyKey: key(),
  });
  renderChatPage(h.layer, `/chat/${value.id}`);
  await advance(200);
  await screen.findByRole('textbox', { name: /Ask anything/ });
  return value.id;
}
async function say(text: string) {
  const box = screen.getByRole('textbox', { name: /Ask anything/ });
  fireEvent.change(box, { target: { value: text } });
  fireEvent.keyDown(box, { key: 'Enter' });
  await advance(20);
}
const rowOf = async (text: string) => (await screen.findByText(text)).closest('article')!;
const link = async (what: 'connect' | 'disconnect') => {
  const done = h.core.client.hosts[what]({ id: host, idempotencyKey: key() });
  await advance(1_000);
  await done;
};

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  resetChatStore();
});
afterEach(() => {
  setDataLayerForTests(undefined);
  vi.useRealTimers();
});

describe('a conversation on a host', () => {
  it('L24b §5.25: shows a message as on its way until the host has it', async () => {
    await open();
    await say('Hello there');
    expect(within(await rowOf('Hello there')).getByText('Sending')).toBeVisible();
    expect(screen.queryByText(/Catching up/)).not.toBeInTheDocument();
    await advance(400);
    expect(screen.queryByText('Sending')).not.toBeInTheDocument();
    expect(screen.queryByText(/did not take/)).not.toBeInTheDocument();
    expect(screen.getAllByText('Hello there')).toHaveLength(1);
  });

  it('L24b §9: says that the copy is old, what waits, and catches up', async () => {
    await open();
    await say('First');
    await advance(60_000);
    await link('disconnect');
    expect(
      await screen.findByText(
        'mac-mini is not connected. You see the last copy of this conversation.',
      ),
    ).toBeVisible();
    await say('Second');
    const second = await rowOf('Second');
    expect(within(second).getByText('Waiting for mac-mini')).toBeVisible();
    // Nobody but the host can do these, so they rest.
    const first = await rowOf('First');
    expect(within(first).getByRole('button', { name: 'Add reaction' })).toBeDisabled();
    expect(within(second).queryByRole('button', { name: 'Add reaction' })).not.toBeInTheDocument();

    fireEvent.click(within(second).getByRole('button', { name: 'Remove' }));
    await advance(50);
    expect(screen.queryByText('Second')).not.toBeInTheDocument();

    await say('Third');
    fireEvent.click(screen.getByRole('button', { name: 'Connect' }));
    await advance(800);
    expect(await screen.findByText('Catching up with mac-mini')).toBeVisible();
    await advance(2_000);
    expect(screen.queryByText('Catching up with mac-mini')).not.toBeInTheDocument();
    expect(within(await rowOf('Third')).queryByText(/Waiting/)).not.toBeInTheDocument();
    expect(
      within(await rowOf('First')).getByRole('button', { name: 'Add reaction' }),
    ).toBeEnabled();
  });

  it('L24b §5.24: says why the host does not take a message, and sends it again', async () => {
    await open('nova');
    await say('Try this');
    await advance(400);
    const row = await rowOf('Try this');
    // Nova works in an agent CLI, and nobody signed it in on that host (L05 §5.14.3).
    expect(
      within(row).getByText(
        /^mac-mini did not take this message\. Sign in to this command-line tool/,
      ),
    ).toBeVisible();
    fireEvent.click(within(row).getByRole('button', { name: 'Retry' }));
    await advance(100);
    expect(within(await rowOf('Try this')).getByText('Sending')).toBeVisible();
    await advance(400);
    fireEvent.click(within(await rowOf('Try this')).getByRole('button', { name: 'Remove' }));
    await advance(50);
    expect(screen.queryByText('Try this')).not.toBeInTheDocument();
  });

  it('R5431: says that the kill switch of the host keeps the run, and where to release it', async () => {
    await open();
    await say('First');
    await advance(400);
    const { hosts } = h.core.state;
    const run = h.core.sim.runs.active()[0]!;
    await act(() => h.core.client.runs.pause({ runId: run.id, idempotencyKey: key() }));
    hosts.get(host).killSwitchOn = true;
    act(() => void hosts.changed(host));
    await advance(100);
    expect(await screen.findByText(/^Paused: the kill switch of mac-mini is on/)).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Resume' })).not.toBeInTheDocument();
    delete hosts.get(host).killSwitchOn;
    act(() => void hosts.changed(host));
    await advance(100);
    expect(await screen.findByRole('button', { name: 'Resume' })).toBeVisible();
  });

  it('L24b §9: goes on from a copy that was cut from its host', async () => {
    const id = await open();
    await say('First');
    await advance(60_000);
    const { state } = h.core;
    const cut = () =>
      state.putConversation({
        ...state.conversation(id),
        mirror: { hostId: host, syncState: 'detached' },
      });
    act(() => void cut());
    await advance(50);
    expect(await screen.findByText(/^Disconnected from mac-mini's copy/)).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    await advance(1_000);
    expect(state.conversation(id).mirror?.syncState).toBe('live');
    expect(screen.queryByText(/^Disconnected/)).not.toBeInTheDocument();
  });
});
