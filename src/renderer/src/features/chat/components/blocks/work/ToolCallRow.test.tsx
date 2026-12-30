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

it.each([
  ['en', 'The picture is no longer kept.'],
  ['pt-BR', 'A imagem não está mais guardada.'],
] as const)(
  'L23 §5.10: a row whose picture was let go stays and says so (%s)',
  async (lng, words) => {
    initI18n({ computer: computerFeature.locales }, lng);
    const call = {
      id: 'call_1',
      kind: 'web' as const,
      label: 'computer',
      status: 'done' as const,
      actionClass: 'observe' as const,
      frame: `blb_${'0'.repeat(64)}` as const,
    };
    render(
      <DataLayerProvider layer={harness.layer}>
        <ToolCallRow call={call} />
      </DataLayerProvider>,
    );
    fireEvent.click(screen.getByRole('button'));
    // The desktop asks for the bytes in the image element, and the Core refuses them.
    fireEvent.error(await screen.findByRole('img'));
    expect(await screen.findByText(words)).toBeVisible();
    expect(screen.queryByRole('img')).toBeNull();
  },
);
