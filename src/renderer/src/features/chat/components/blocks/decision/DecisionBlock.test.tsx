import { act, fireEvent, render, screen } from '@testing-library/react';
import { TooltipProvider } from '@/design-system/primitives';
import { initI18n } from '@/shared/i18n';
import { flushHeldAnswers, resetAnswers } from '@/shared/lib/deferred-answers';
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
  afterEach(() => {
    vi.useRealTimers();
    resetAnswers();
  });

  it('resolves to one line and undoes back to the options', () => {
    renderDecision();
    fireEvent.click(screen.getByRole('button', { name: /Merge now/ }));
    expect(screen.getByText('Merge now', { selector: 'strong' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(screen.getByRole('button', { name: /Merge now/ })).toBeInTheDocument();
  });

  it('answers through the Core after the undo window: the choice and Undo show at once', async () => {
    vi.useFakeTimers();
    const onAnswer = vi.fn().mockResolvedValue(true);
    renderDecision({ onAnswer });
    fireEvent.click(screen.getByRole('button', { name: /Merge now/ }));
    expect(screen.getByText('Merge now', { selector: 'strong' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Undo' })).toBeInTheDocument();
    // The first answer wins in the Core: nothing is sent while the person can still take it back.
    expect(onAnswer).not.toHaveBeenCalled();
    await act(() => vi.advanceTimersByTimeAsync(UNDO_MS + 50));
    expect(onAnswer).toHaveBeenCalledExactlyOnceWith('merge');
    // Sent: final, no Undo, and the choice stays until the block arrives resolved.
    const undo = screen.queryByRole('button', { name: 'Undo' });
    expect(undo === null || undo.hasAttribute('inert')).toBe(true);
    expect(screen.getByText('Merge now', { selector: 'strong' })).toBeInTheDocument();
  });

  it('Undo inside the window cancels the send and restores the options', async () => {
    vi.useFakeTimers();
    const onAnswer = vi.fn().mockResolvedValue(true);
    renderDecision({ onAnswer });
    fireEvent.click(screen.getByRole('button', { name: /Merge now/ }));
    await act(() => vi.advanceTimersByTimeAsync(2_000));
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(screen.getByRole('button', { name: /Merge now/ })).toBeInTheDocument();
    await act(() => vi.advanceTimersByTimeAsync(UNDO_MS * 2));
    expect(onAnswer).not.toHaveBeenCalled();
  });

  it('sends a held answer as soon as the person leaves (flush), never dropping it', async () => {
    vi.useFakeTimers();
    const onAnswer = vi.fn().mockResolvedValue(true);
    renderDecision({ onAnswer });
    fireEvent.click(screen.getByRole('button', { name: /Hold/ }));
    expect(onAnswer).not.toHaveBeenCalled();
    await act(() => flushHeldAnswers());
    expect(onAnswer).toHaveBeenCalledExactlyOnceWith('hold');
    // Nothing is sent twice when the window closes later.
    await act(() => vi.advanceTimersByTimeAsync(UNDO_MS * 2));
    expect(onAnswer).toHaveBeenCalledTimes(1);
  });

  it('sends a held answer when the page is hidden or unloads', async () => {
    vi.useFakeTimers();
    const onAnswer = vi.fn().mockResolvedValue(true);
    renderDecision({ onAnswer });
    fireEvent.click(screen.getByRole('button', { name: /Merge now/ }));
    act(() => {
      window.dispatchEvent(new Event('pagehide'));
    });
    expect(onAnswer).toHaveBeenCalledExactlyOnceWith('merge');
  });

  it('drops the held answer when the Core resolved the request meanwhile (expired, other window)', async () => {
    vi.useFakeTimers();
    const onAnswer = vi.fn().mockResolvedValue(true);
    const view = renderDecision({ onAnswer });
    fireEvent.click(screen.getByRole('button', { name: /Merge now/ }));
    view.rerender(
      <TooltipProvider>
        <DecisionBlock block={{ ...block, resolvedOptionId: 'hold' }} onAnswer={onAnswer} />
      </TooltipProvider>,
    );
    // The real state is shown, and our answer is never sent.
    expect(screen.getByText('Hold', { selector: 'strong' })).toBeInTheDocument();
    await act(() => vi.advanceTimersByTimeAsync(UNDO_MS * 2));
    expect(onAnswer).not.toHaveBeenCalled();
  });

  it('puts the options back when the Core refuses the answer', async () => {
    vi.useFakeTimers();
    const onAnswer = vi.fn().mockResolvedValue(false);
    renderDecision({ onAnswer });
    fireEvent.click(screen.getByRole('button', { name: /Merge now/ }));
    await act(() => vi.advanceTimersByTimeAsync(UNDO_MS + 50));
    expect(screen.getByRole('button', { name: /Merge now/ })).toBeInTheDocument();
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
