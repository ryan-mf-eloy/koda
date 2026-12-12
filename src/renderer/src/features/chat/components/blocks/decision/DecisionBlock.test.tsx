import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { TooltipProvider } from '@/design-system/primitives';
import { initI18n } from '@/shared/i18n';
import type { DecisionBlockData } from '../types';
import { DecisionBlock, UNDO_MS } from './DecisionBlock';

initI18n({}, 'en');

const block: DecisionBlockData = {
  type: 'decision',
  id: 'd1',
  title: 'Merge #412?',
  options: [
    { id: 'merge', label: 'Merge now', recommended: true },
    { id: 'hold', label: 'Hold', tone: 'danger' },
  ],
};

const renderDecision = (props: Partial<Parameters<typeof DecisionBlock>[0]> = {}) =>
  render(
    <TooltipProvider>
      <DecisionBlock block={block} {...props} />
    </TooltipProvider>,
  );

describe('DecisionBlock', () => {
  afterEach(() => vi.useRealTimers());

  it('resolves to one line and undoes back to the options', () => {
    renderDecision();
    fireEvent.click(screen.getByRole('button', { name: /Merge now/ }));
    expect(screen.getByText('Merge now', { selector: 'strong' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(screen.getByRole('button', { name: /Merge now/ })).toBeInTheDocument();
  });

  it('answers through the Core: the choice shows at once and there is no Undo (first answer wins)', async () => {
    const onAnswer = vi.fn().mockResolvedValue(true);
    renderDecision({ onAnswer });
    fireEvent.click(screen.getByRole('button', { name: /Merge now/ }));
    expect(onAnswer).toHaveBeenCalledWith('merge');
    expect(screen.getByText('Merge now', { selector: 'strong' })).toBeInTheDocument();
    await act(() => Promise.resolve());
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
  });

  it('puts the options back when the Core refuses the answer', async () => {
    const onAnswer = vi.fn().mockResolvedValue(false);
    renderDecision({ onAnswer });
    fireEvent.click(screen.getByRole('button', { name: /Merge now/ }));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /Merge now/ })).toBeInTheDocument(),
    );
  });

  it('follows the Core: a block that arrives resolved shows its answer', () => {
    renderDecision({ onAnswer: vi.fn(), block: { ...block, resolvedOptionId: 'hold' } });
    expect(screen.getByText('Hold', { selector: 'strong' })).toBeInTheDocument();
  });

  it('chooses with number keys while focus is inside', () => {
    renderDecision();
    const first = screen.getByRole('button', { name: /Merge now/ });
    first.focus();
    fireEvent.keyDown(first, { key: '2' });
    expect(screen.getByText('Hold', { selector: 'strong' })).toBeInTheDocument();
  });

  it('only offers Undo for a few seconds', () => {
    vi.useFakeTimers();
    renderDecision();
    fireEvent.click(screen.getByRole('button', { name: /Merge now/ }));
    expect(screen.getByRole('button', { name: 'Undo' })).toBeInTheDocument();
    act(() => vi.advanceTimersByTime(UNDO_MS + 50));
    // Gone, or fading out (motion marks exiting elements inert).
    const undo = screen.queryByRole('button', { name: 'Undo' });
    expect(undo === null || undo.hasAttribute('inert')).toBe(true);
  });

  it('is controlled when onChange is given', () => {
    const onChange = vi.fn();
    renderDecision({ onChange });
    fireEvent.click(screen.getByRole('button', { name: /Hold/ }));
    expect(onChange).toHaveBeenCalledWith({ ...block, resolvedOptionId: 'hold' });
    // The parent did not update the block, so the options are still shown.
    expect(screen.getByRole('button', { name: /Merge now/ })).toBeInTheDocument();
  });

  it('shows an already answered decision without Undo', () => {
    renderDecision({ block: { ...block, resolvedOptionId: 'merge' } });
    expect(screen.getByText('Merge now', { selector: 'strong' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
  });
});
