import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { it, expect, vi, afterEach } from 'vitest';
import { createHarness } from '@/services/data/test-harness';
import { setDataLayerForTests } from '@/services/data/runtime';
import { runCommand, loadAgentView } from '@/services';
import { settingsFeature } from '@/features/settings';
import { initI18n } from '@/shared/i18n';
import { formatBytes } from '@/shared/lib/format';
import en from '../i18n/en.json';
import ptBR from '../i18n/pt-BR.json';
import { KnowledgeDetails } from './KnowledgeDetails';

afterEach(() => setDataLayerForTests(undefined));

async function setup(locale: 'en' | 'pt-BR' = 'en') {
  initI18n({ agents: { en, 'pt-BR': ptBR }, settings: settingsFeature.locales }, locale);
  const h = createHarness({ target: 'desktop' });
  setDataLayerForTests(h.layer);
  const agent = await loadAgentView('nova');
  if (!agent) throw new Error('Missing fixture');
  const source = await runCommand('knowledge.addLink', {
    agentId: agent.coreId,
    url: 'https://example.test/recording',
  });
  const { item } = h.core.state.knowledge.get(source.id);
  delete item.error;
  item.status = 'indexing';
  const indexing = (locale === 'en' ? en : ptBR).indexing;
  function show() {
    render(<KnowledgeDetails item={item} change={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: indexing.docs }));
  }
  return { h, item, indexing, show };
}
const button = (name: string) => screen.findByRole('button', { name });

it('L13: discloses the manifest and host and starts no transfer on cancellation or a stale manifest', async () => {
  const { h, item, show } = await setup();
  item.readImages = 'local';
  const assets = h.core.state.embeddings.assets;
  if (!assets) throw new Error('Missing assets');
  const refresh = () =>
    act(async () => h.layer.cache.refetch(h.layer.cache.entry('memory.embeddingStatus', {}).key));
  show();
  expect(await screen.findByText(formatBytes(assets.ocr.bytes), { exact: false })).toBeVisible();
  const ask = async () => {
    fireEvent.click(await button('Download text recognition'));
    const dialog = await screen.findByRole('dialog', { name: 'Download text recognition' });
    expect(dialog).toHaveTextContent('raw.githubusercontent.com');
    expect(dialog).toHaveTextContent(formatBytes(assets.ocr.bytes));
    expect(dialog).toHaveTextContent(assets.ocr.bytes.toLocaleString('en'));
    return within(dialog);
  };
  const first = await ask();
  fireEvent.click(first.getByRole('button', { name: 'Cancel' }));
  expect(await screen.findByRole('dialog', { name: item.name })).toBeVisible();
  await ask();
  assets.ocr.bytes += 1;
  await refresh();
  expect(screen.queryByRole('dialog', { name: 'Download text recognition' })).toBeNull();
  expect(h.callsTo('knowledge.acceptOcrDownload')).toHaveLength(0);
  const last = await ask();
  fireEvent.click(last.getByRole('button', { name: 'Download' }));
  await waitFor(() => expect(h.callsTo('knowledge.acceptOcrDownload')).toHaveLength(1));
  expect(h.callsTo('memory.acceptModelDownload')).toHaveLength(0);
});
it('L13: shows OCR progress and integrity failure before asking again', async () => {
  const { h, item, show } = await setup();
  item.readImages = 'local';
  const file = h.core.state.embeddings.assets?.ocr;
  if (!file) throw new Error('Missing assets');
  file.downloading = true;
  file.received = 425_000;
  show();
  expect(
    await screen.findByText(
      'Downloading ' + formatBytes(file.received) + ' of ' + formatBytes(file.bytes),
    ),
  ).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Download text recognition' })).toBeNull();
  file.downloading = false;
  file.error = 'embedding.integrity';
  await act(async () =>
    h.layer.cache.refetch(h.layer.cache.entry('memory.embeddingStatus', {}).key),
  );
  expect(await screen.findByText(/integrity check failed/i)).toBeVisible();
  fireEvent.click(await button('Retry text recognition download'));
  expect(h.callsTo('knowledge.acceptOcrDownload')).toHaveLength(0);
  expect(await screen.findByRole('dialog', { name: 'Download text recognition' })).toBeVisible();
});
