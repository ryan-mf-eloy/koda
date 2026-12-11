import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import type { ReasoningEffort } from '@/domain';
import { effortStepFromRatio, nextEffortStep } from './effort-levels';
import { EffortPill } from './EffortPill';
import { EffortSlider } from './EffortSlider';

const labels: Record<ReasoningEffort, string> = {
  none: 'None',
  minimal: 'Minimal',
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  xhigh: 'Extra high',
  max: 'Max',
};

function Harness({ initial = 'medium' as ReasoningEffort, onChange = vi.fn() }) {
  const [value, setValue] = useState<ReasoningEffort>(initial);
  return (
    <EffortSlider
      aria-label="Effort"
      labels={labels}
      value={value}
      onValueChange={(next) => {
        setValue(next);
        onChange(next);
      }}
    />
  );
}

describe('effort steps', () => {
  it('snaps a track position to the nearest level', () => {
    expect(effortStepFromRatio(-0.4)).toBe(0);
    expect(effortStepFromRatio(0.2)).toBe(1);
    expect(effortStepFromRatio(0.55)).toBe(2);
    expect(effortStepFromRatio(1.7)).toBe(3);
    expect(effortStepFromRatio(Number.NaN)).toBe(0);
  });

  it('maps keys to steps and ignores other keys', () => {
    expect(nextEffortStep(1, 'ArrowRight')).toBe(2);
    expect(nextEffortStep(3, 'ArrowUp')).toBe(3);
    expect(nextEffortStep(0, 'ArrowLeft')).toBe(0);
    expect(nextEffortStep(2, 'Home')).toBe(0);
    expect(nextEffortStep(0, 'End')).toBe(3);
    expect(nextEffortStep(1, 'a')).toBeNull();
  });
});

describe('EffortSlider', () => {
  it('is a slider that speaks the level name and moves with the keyboard', () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    const slider = screen.getByRole('slider', { name: 'Effort' });
    expect(slider).toHaveAttribute('aria-valuetext', 'Medium');
    expect(slider).toHaveAttribute('aria-valuemax', '3');

    fireEvent.keyDown(slider, { key: 'ArrowRight' });
    expect(slider).toHaveAttribute('aria-valuetext', 'High');
    fireEvent.keyDown(slider, { key: 'End' });
    expect(slider).toHaveAttribute('aria-valuetext', 'Max');
    fireEvent.keyDown(slider, { key: 'End' });
    fireEvent.keyDown(slider, { key: 'Home' });
    expect(onChange.mock.calls.map(([effort]) => effort)).toEqual(['high', 'max', 'low']);
  });

  it('ignores input when disabled', () => {
    const onChange = vi.fn();
    render(
      <EffortSlider
        disabled
        aria-label="Effort"
        labels={labels}
        value="low"
        onValueChange={onChange}
      />,
    );
    fireEvent.keyDown(screen.getByRole('slider'), { key: 'ArrowRight' });
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe('EffortPill', () => {
  it('shows the label and marks its level', () => {
    render(<EffortPill effort="max" label="Max" />);
    expect(screen.getByText('Max')).toHaveAttribute('data-effort', 'max');
  });
});
