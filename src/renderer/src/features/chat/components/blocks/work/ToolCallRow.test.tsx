import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { computerFeature } from '@/features/computer';
import { DataLayerProvider } from '@/services';
import { setDataLayerForTests } from '@/services/data/runtime';
import { createHarness, startComputer, type Harness } from '@/services/data/test-harness';
import { initI18n } from '@/shared/i18n';
import { ToolCallRow } from './ToolCallRow';

let harness: Harness;
beforeEach(() => {
  initI18n({ computer: computerFeature.locales }, 'en');
  harness = createHarness();
  setDataLayerForTests(harness.layer);
});
afterEach(() => {
  setDataLayerForTests(undefined);
  harness.layer.dispose();
  harness.core.dispose();
});

it('L23 §9: a call of the browser shows its class, and its picture when the row is open', async () => {
  const { session } = startComputer(harness, 'browser');
  const frame = session.actions.at(-1)?.frame;
  if (!frame) throw new Error('the action left a picture');
  render(
    <DataLayerProvider layer={harness.layer}>
      <ToolCallRow
        call={{
          id: 'call_1',
          kind: 'web',
          label: 'Looked at the page',
          status: 'done',
          actionClass: 'observe',
          frame,
        }}
      />
    </DataLayerProvider>,
  );
  expect(screen.getByText('Looks')).toBeVisible();
  expect(screen.queryByRole('img')).toBeNull();
  fireEvent.click(screen.getByRole('button'));
  expect(await screen.findByRole('img', { name: 'Picture after this action' })).toBeVisible();
});
