import { act, render } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/design-system/primitives';
import { DataLayerProvider } from '@/services';
import { setDataLayerForTests } from '@/services/data/runtime';
import { createHarness } from '@/services/data/test-harness';
import { initI18n } from '@/shared/i18n';
import en from '../i18n/en.json';
import ptBR from '../i18n/pt-BR.json';
import { StatusBar } from '../components/StatusBar';

initI18n({ statusbar: { en, 'pt-BR': ptBR } }, 'en');
const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }));
afterEach(() => {
  setDataLayerForTests(undefined);
  vi.useRealTimers();
});

it('R4666: tells a Core that started again what the window shows', async () => {
  const harness = createHarness({ target: 'web', params: 'live=off' });
  setDataLayerForTests(harness.layer);
  render(
    <TooltipProvider>
      <DataLayerProvider layer={harness.layer}>
        <MemoryRouter initialEntries={['/chat/dm-nova']}>
          <StatusBar />
        </MemoryRouter>
      </DataLayerProvider>
    </TooltipProvider>,
  );
  await advance(1_500);
  const focusBefore = harness.callsTo('status.setFocus');
  expect(focusBefore.length).toBe(1);
  expect(focusBefore[0]?.input).toMatchObject({ conversationId: expect.stringMatching(/^cnv_/) });
  const watchesBefore = harness.callsTo('status.watch').length;

  // The port drops and a new one arrives (same data, next epoch).
  harness.transport.close();
  await advance(200);
  harness.transport.open(harness.client, 2);
  await advance(3_000);

  expect(harness.callsTo('status.watch').length).toBeGreaterThan(watchesBefore);
  const last = harness.calls.findLastIndex((call) => call.path === 'status.watch');
  const focusAfter = harness.calls.slice(last).filter((call) => call.path === 'status.setFocus');
  const { clientId, conversationId } = focusBefore[0]?.input as Record<string, unknown>;
  expect(focusAfter).toMatchObject([{ input: { clientId, conversationId } }]);
});
