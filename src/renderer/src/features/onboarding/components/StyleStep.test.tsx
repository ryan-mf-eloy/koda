import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { it, expect } from 'vitest';
import { DataLayerProvider } from '@/services';
import { createHarness } from '@/services/data/test-harness';
import { usePreferences } from '@/shared/preferences';
import { StyleStep } from './StyleStep';

it('L26 AC 19 leaves optional downloads untouched until the explicit local-search confirmation', async () => {
  const h = createHarness({ target: 'web', params: 'live=off' });
  usePreferences.setState({ reduceMotion: true, theme: 'dark' });
  const page = render(
    <DataLayerProvider layer={h.layer}>
      <StyleStep />
    </DataLayerProvider>,
  );
  try {
    const download = await screen.findByRole('button', { name: 'memory.e5.download' });
    expect(h.callsTo('memory.acceptModelDownload')).toHaveLength(0);
    fireEvent.click(download);
    expect(h.callsTo('memory.acceptModelDownload')).toHaveLength(0);
    fireEvent.click(await screen.findByRole('button', { name: 'memory.download' }));
    await waitFor(() => expect(h.callsTo('memory.acceptModelDownload')).toHaveLength(1));
    expect(h.callsTo('knowledge.acceptOcrDownload')).toHaveLength(0);
  } finally {
    page.unmount();
    h.layer.dispose();
    h.core.dispose();
  }
});
