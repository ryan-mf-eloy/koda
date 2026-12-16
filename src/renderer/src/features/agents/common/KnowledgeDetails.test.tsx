import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { it, expect, vi, afterEach } from 'vitest';
import { createHarness } from '@/services/data/test-harness';
import { setDataLayerForTests } from '@/services/data/runtime';
import { runCommand, loadAgentView } from '@/services';
import { initI18n } from '@/shared/i18n';
import en from '../i18n/en.json';
import ptBR from '../i18n/pt-BR.json';
import { KnowledgeDetails } from './KnowledgeDetails';

afterEach(() => setDataLayerForTests(undefined));

it.each([
  ['en', true],
  ['pt-BR', true],
  ['en', false],
] as const)(
  'L13 §6: %s displays a separate cost warning for an interrupted call (%s)',
  async (locale, interrupted) => {
    initI18n({ agents: { en, 'pt-BR': ptBR } }, locale);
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
    item.paused = { reason: 'confirm', tokens: 0, costMicro: null };
    item.warnings = [
      { key: interrupted ? 'agents.indexing.mediaInterrupted' : 'knowledge.budget_paused' },
    ];
    render(<KnowledgeDetails item={item} change={vi.fn()} />);
    const { indexing } = locale === 'en' ? en : ptBR;
    fireEvent.click(screen.getByRole('button', { name: indexing.docs }));
    const label = interrupted
      ? indexing.retryMedia
      : indexing.estimate.replace('{{tokens}}', '0').replace('{{cost}}', '—');
    const action = await screen.findByRole('button', { name: label });
    if (interrupted) expect(screen.getByText(indexing.mediaInterrupted)).toBeVisible();
    else expect(screen.queryByText(indexing.mediaInterrupted)).toBeNull();
    expect(h.callsTo('knowledge.resume')).toHaveLength(0);
    fireEvent.click(action);
    fireEvent.click(action);
    await waitFor(() => expect(h.callsTo('knowledge.resume')).toHaveLength(1));
    expect(h.callsTo('knowledge.resume')[0]!.input).toMatchObject({
      id: item.id,
      confirmEstimate: true,
    });
  },
);
