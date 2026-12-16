import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/design-system/primitives';
import { DataLayerProvider } from '@/services';
import { setDataLayerForTests } from '@/services/data/runtime';
import { createHarness, fixtureId } from '@/services/data/test-harness';
import { initI18n } from '@/shared/i18n';
import { resetApprovalFacts } from '@/shared/lib/approval-facts';
import { flushHeldAnswers, resetAnswers } from '@/shared/lib/deferred-answers';
import en from '../i18n/en.json';
import ptBR from '../i18n/pt-BR.json';
import { resetInboxStore } from '../store';
import { DecisionBox } from './DecisionBox';

initI18n({ inbox: { en, 'pt-BR': ptBR } }, 'en');

afterEach(() => {
  resetAnswers();
  resetApprovalFacts();
  resetInboxStore();
  setDataLayerForTests(undefined);
  vi.useRealTimers();
});

it('only offers Undo until an approval answer actually goes out', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const harness = createHarness({ target: 'web', params: 'live=off' });
  setDataLayerForTests(harness.layer);
  await harness.client.sessions.send({
    conversationId: fixtureId('cnv', 'dm-nova'),
    text: 'fixture:writeNeedsApproval',
    uploadIds: [],
    delivery: 'queue',
  });
  await vi.advanceTimersByTimeAsync(6_000);
  const approval = (await harness.client.approvals.list({ state: 'pending' })).items[0];
  if (!approval) throw new Error('missing approval');
  render(
    <TooltipProvider>
      <DataLayerProvider layer={harness.layer}>
        <DecisionBox
          item={{
            id: approval.id,
            title: 'Request',
            kind: 'decision',
            body: '',
            href: '/inbox',
            at: new Date().toISOString(),
            read: false,
          }}
        />
      </DataLayerProvider>
    </TooltipProvider>,
  );
  await act(() => vi.advanceTimersByTimeAsync(100));
  fireEvent.click(screen.getByRole('button', { name: /Approve/ }));
  expect(screen.getByRole('button', { name: 'Undo' })).toBeVisible();
  await act(async () => {
    await flushHeldAnswers();
  });
  expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
  expect(harness.callsTo('approvals.answer')).toHaveLength(1);
});
