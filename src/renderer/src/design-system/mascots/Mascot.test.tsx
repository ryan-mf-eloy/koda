import { render, screen } from '@testing-library/react';
import type { AgentMood } from '@/domain';
import { AgentAvatar } from './AgentAvatar';
import { AgentStack } from './AgentStack';
import { Mascot } from './Mascot';
import { mascotShapes } from './shapes';

const moods: AgentMood[] = [
  'idle',
  'thinking',
  'working',
  'speaking',
  'success',
  'error',
  'waiting',
  'sleeping',
];

describe('Mascot', () => {
  it.each(moods)('renders the %s mood at every size class', (mood) => {
    for (const size of ['xs', 'md', 'hero'] as const) {
      const { unmount } = render(
        <Mascot
          spec={{ seed: 's', shape: 'blob', hue: 120, eyes: 'wide' }}
          mood={mood}
          size={size}
          label={`m-${mood}`}
        />,
      );
      expect(screen.getByRole('img', { name: `m-${mood}` })).toHaveAttribute('data-mood', mood);
      unmount();
    }
  });

  it.each(mascotShapes)('renders the %s shape', (shape) => {
    render(
      <Mascot spec={{ seed: shape, shape, hue: 245, eyes: 'round' }} size="xl" label={shape} />,
    );
    expect(screen.getByRole('img', { name: shape })).toBeInTheDocument();
  });

  it('is decorative without a label and accepts numeric sizes', () => {
    const { container } = render(
      <Mascot spec={{ seed: 'd', shape: 'gem', hue: 10, eyes: 'dot' }} size={50} />,
    );
    const svg = container.querySelector('svg')!;
    expect(svg).toHaveAttribute('aria-hidden', 'true');
    expect(svg).toHaveAttribute('width', '50');
  });

  it('uses unique gradient ids per instance', () => {
    const spec = { seed: 'u', shape: 'cube', hue: 30, eyes: 'oval' } as const;
    const { container } = render(
      <>
        <Mascot spec={spec} />
        <Mascot spec={spec} />
      </>,
    );
    const ids = [...container.querySelectorAll('linearGradient')].map((node) => node.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe('AgentAvatar and AgentStack', () => {
  const agent = {
    name: 'Nova',
    mascot: { seed: 'nova', shape: 'gem', hue: 55, eyes: 'round' } as const,
  };

  it('labels the avatar with the agent name', () => {
    render(<AgentAvatar agent={{ ...agent, mood: 'waiting' }} />);
    expect(screen.getByRole('img', { name: 'Nova' })).toBeInTheDocument();
  });

  it('collapses extra agents into +N', () => {
    const agents = Array.from({ length: 6 }, (_, i) => ({ ...agent, name: `A${i}` }));
    render(<AgentStack agents={agents} max={4} />);
    expect(screen.getByText('+3')).toBeInTheDocument();
  });
});
