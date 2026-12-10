import { useState } from 'react';
import type { AgentMood, MascotSpec } from '@/domain';
import {
  AgentAvatar,
  AgentStack,
  Mascot,
  MascotLoader,
  MascotPicker,
  mascotShapes,
  randomMascot,
} from '@/design-system/mascots';
import { Specimen } from '../components/Specimen';
import type { GallerySection } from '../section';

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
const sampleHues = [55, 155, 245, 300, 350];
const eyesFor = ['round', 'oval', 'wide', 'dot'] as const;

/** The seven agents of the mock workspace (same specs as the fixtures). */
const team: { name: string; mascot: MascotSpec; mood: AgentMood }[] = [
  { name: 'Nova', mascot: { seed: 'nova', shape: 'gem', hue: 55, eyes: 'round' }, mood: 'working' },
  {
    name: 'Rune',
    mascot: { seed: 'rune', shape: 'cube', hue: 155, eyes: 'oval' },
    mood: 'waiting',
  },
  { name: 'Echo', mascot: { seed: 'echo', shape: 'drop', hue: 245, eyes: 'wide' }, mood: 'idle' },
  {
    name: 'Juno',
    mascot: { seed: 'juno', shape: 'cloud', hue: 300, eyes: 'round' },
    mood: 'success',
  },
  { name: 'Pixel', mascot: { seed: 'pixel', shape: 'star', hue: 350, eyes: 'dot' }, mood: 'error' },
  {
    name: 'Sage',
    mascot: { seed: 'sage', shape: 'pill', hue: 190, eyes: 'oval' },
    mood: 'sleeping',
  },
  { name: 'Bolt', mascot: { seed: 'bolt', shape: 'hex', hue: 25, eyes: 'wide' }, mood: 'thinking' },
];
const echo = team[2]!.mascot;
const sizes = ['xs', 'sm', 'md', 'lg', 'xl', '2xl', 'hero'] as const;

function Caption({ children }: { children: string }) {
  return <span className="font-mono text-2xs text-fg-muted">{children}</span>;
}

function PickerDemo() {
  const [spec, setSpec] = useState<MascotSpec>(randomMascot('gallery'));
  return (
    <MascotPicker
      value={spec}
      onChange={setSpec}
      labels={{ shape: 'Shape', color: 'Color', eyes: 'Eyes', shuffle: 'Shuffle' }}
    />
  );
}

function Mascots() {
  return (
    <div className="flex flex-col gap-6">
      <Specimen
        title="Shapes × hues"
        description="Nine silhouettes; body colors come from one OKLCH hue. Size xl (64)."
        column
      >
        {sampleHues.map((hue, row) => (
          <div key={hue} className="flex flex-wrap items-end gap-4">
            {mascotShapes.map((shape, i) => (
              <Mascot
                key={shape}
                spec={{ seed: `${shape}-${hue}`, shape, hue, eyes: eyesFor[(i + row) % 4]! }}
                size="xl"
                label={`${shape} ${hue}`}
              />
            ))}
          </div>
        ))}
      </Specimen>

      <Specimen title="Moods" description="Every mood at 2xl (96).">
        <div className="grid w-full grid-cols-4 gap-6">
          {moods.map((mood, i) => (
            <div key={mood} className="flex flex-col items-center gap-2" data-mood-demo={mood}>
              <Mascot spec={team[i % team.length]!.mascot} mood={mood} size="2xl" label={mood} />
              <Caption>{mood}</Caption>
            </div>
          ))}
        </div>
      </Specimen>

      <Specimen
        title="Moods at small sizes"
        description="Below 28px, details drop; eyes stay."
        column
      >
        {(['xs', 'sm', 'md', 'lg'] as const).map((size) => (
          <div key={size} className="flex items-center gap-4" data-size-demo={size}>
            <span className="w-8 font-mono text-2xs text-fg-muted">{size}</span>
            {moods.map((mood, i) => (
              <Mascot key={mood} spec={team[i % team.length]!.mascot} mood={mood} size={size} />
            ))}
            {team.map((agent) => (
              <Mascot key={agent.name} spec={agent.mascot} size={size} />
            ))}
          </div>
        ))}
      </Specimen>

      <Specimen title="Size ramp">
        <div className="flex items-end gap-5">
          {sizes.map((size) => (
            <div key={size} className="flex flex-col items-center gap-2">
              <Mascot spec={echo} size={size} />
              <Caption>{size}</Caption>
            </div>
          ))}
        </div>
      </Specimen>

      <Specimen
        title="AgentAvatar"
        description="Status ring for working, dots for waiting / error / success, dim when sleeping."
      >
        {team.map((agent) => (
          <div key={agent.name} className="flex flex-col items-center gap-2">
            <AgentAvatar agent={agent} size="lg" ringClassName="ring-surface" />
            <Caption>{agent.mood}</Caption>
          </div>
        ))}
        <div className="flex items-center gap-3 pl-6">
          {team.slice(0, 4).map((agent) => (
            <AgentAvatar key={agent.name} agent={agent} size="sm" ringClassName="ring-surface" />
          ))}
        </div>
      </Specimen>

      <Specimen title="AgentStack" description="Row with +N, and the cluster used in channel rows.">
        <AgentStack
          agents={team}
          size="md"
          surfaceClassName="bg-surface"
          ringClassName="ring-surface"
        />
        <AgentStack
          agents={team.slice(0, 3)}
          size="sm"
          surfaceClassName="bg-surface"
          ringClassName="ring-surface"
        />
        {[2, 3, 4, 7].map((count) => (
          <div key={count} className="flex items-center gap-2 rounded-md px-2 py-1 hover:bg-hover">
            <AgentStack agents={team.slice(0, count)} layout="cluster" size="md" />
            <span className="text-sm">#launch-{count}</span>
          </div>
        ))}
      </Specimen>

      <Specimen title="MascotLoader" className="h-64 p-0">
        <MascotLoader caption="Waking up your team…" />
      </Specimen>

      <Specimen title="MascotPicker" description="Used when creating an agent.">
        <PickerDemo />
      </Specimen>
    </div>
  );
}

export const section: GallerySection = {
  id: 'mascots',
  title: 'Mascots',
  order: 5,
  Component: Mascots,
};
