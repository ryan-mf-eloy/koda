import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, it, expect, vi } from 'vitest';
import { setDataLayerForTests } from '@/services/data/runtime';
import { createHarness, fixtureId, installCrypto } from '@/services/data/test-harness';
import { initI18n } from '@/shared/i18n';
import en from '../../i18n/en.json';
import ptBR from '../../i18n/pt-BR.json';
import { WebPageView } from './WebPageView';

initI18n({ agents: { en, 'pt-BR': ptBR } }, 'en');
installCrypto();
afterEach(() => {
  setDataLayerForTests(undefined);
  vi.useRealTimers();
});

async function viewer() {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const h = createHarness({ target: 'desktop' });
  setDataLayerForTests(h.layer);
  const agentId = fixtureId('agt', 'nova');
  const track = async (name: string) => {
    const path = h.core.state.agent(agentId).storage.outputDir + '/' + name;
    h.core.state.files.output(agentId, path, new TextEncoder().encode('<h1>' + name + '</h1>'));
    return (await h.core.client.artifacts.track({ agentId, path })).value;
  };
  const a = await track('first.html');
  const mount = () =>
    render(<WebPageView id={a.id} version={a.currentVersion} url="First" blocks={[]} />);
  const view = mount();
  const first = await screen.findByTitle('First');
  const urls = () => h.callsTo('artifacts.frameUrl').length;
  expect(urls()).toBe(1);
  return { h, urls, first, agentId, track, view, mount };
}

it('L14 §5.9: updating a sibling artifact preserves the open page and does not mint a snapshot', async () => {
  const { h, first, agentId, track, urls } = await viewer();
  first.dataset.retained = 'yes';
  await act(async () => {
    await track('second.html');
    h.layer.applyFeedItem({
      seq: h.layer.feedPosition + 1,
      topic: 'artifacts',
      entityId: agentId,
      op: 'upsert',
    });
    await vi.advanceTimersByTimeAsync(100);
  });
  expect(urls()).toBe(1);
  expect(screen.getByTitle('First')).toBe(first);
  expect(first.dataset.retained).toBe('yes');
  fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
  await waitFor(() => expect(urls()).toBe(2));
  await waitFor(() => expect(screen.getByTitle('First')).not.toBe(first));
});

it('L14 §5.9: an expired snapshot is never mounted again after an eleven-minute visit', async () => {
  const { first, view, mount, urls } = await viewer();
  const url = first.getAttribute('src');
  vi.setSystemTime(Date.now() + 11 * 60_000);
  view.unmount();
  const second = mount();
  expect(second.container.querySelector('iframe')?.getAttribute('src')).not.toBe(url);
  expect(await screen.findByTitle('First')).not.toHaveAttribute('src', url);
  expect(urls()).toBe(2);
});

it('L30 AC 12: even a same-epoch port replacement retires closed page grants without dropping ordinary queries', async () => {
  const { h, view, mount, first, urls } = await viewer();
  const original = first.getAttribute('src');
  view.unmount();
  const list = h.layer.cache.entry('agents.list', {}).snapshot;
  const { coreEpoch } = h.layer.connection.current;
  act(() => h.transport.close());
  const second = mount();
  expect(!!second.container.querySelector('iframe')).toBe(false);
  expect(urls()).toBe(1);

  await act(async () => {
    h.transport.open(h.client, coreEpoch);
    await vi.advanceTimersByTimeAsync(200);
  });
  expect(h.layer.connection.isReady()).toBe(true);
  expect(h.reloads).toBe(0);
  expect(h.layer.cache.entry('agents.list', {}).snapshot).toBe(list);
  expect((await screen.findByTitle('First')).getAttribute('src') === original).toBe(false);
  expect(urls()).toBe(2);
});
