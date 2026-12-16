import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, it, expect } from 'vitest';
import { MemoryRouter } from 'react-router';
import { loadAgentView, runCommand, readQuery } from '@/services';
import { setDataLayerForTests } from '@/services/data/runtime';
import { createHarness } from '@/services/data/test-harness';
import { TooltipProvider } from '@/design-system/primitives';
import { initI18n } from '@/shared/i18n';
import en from '../i18n/en.json';
import ptBR from '../i18n/pt-BR.json';
import { DraftProvider } from '../store/draft-context';
import { createDraftStore } from '../store/draft-store';
import { MemorySection } from './MemorySection';
initI18n({ agents: { en, 'pt-BR': ptBR } }, 'en');
afterEach(() => setDataLayerForTests(undefined));
it('L11 updates the pinned row from Core without dirtying the agent draft', async () => {
  const h = createHarness({ target: 'web' });
  setDataLayerForTests(h.layer);
  const agent = await loadAgentView('nova');
  if (!agent) throw new Error('Missing fixture');
  const { id } = await runCommand('memory.create', {
    scope: 'agent',
    agentId: agent.coreId,
    kind: 'fact',
    title: 'Travel rule',
    content: 'Prefer rail',
  });
  const store = createDraftStore({ ...agent, memoryEnabled: true });
  render(
    <MemoryRouter>
      <TooltipProvider>
        <DraftProvider store={store}>
          <MemorySection />
        </DraftProvider>
      </TooltipProvider>
    </MemoryRouter>,
  );
  const row = (await screen.findByText('Travel rule')).closest('li')!;
  fireEvent.click(within(row).getByRole('button', { name: 'Pin' }));
  expect(await screen.findByRole('button', { name: 'Unpin' })).toBeVisible();
  expect(await readQuery('memory.get', { id })).toMatchObject({ pinned: true });
  expect(store.getState().draft).toEqual(store.getState().original);
});
