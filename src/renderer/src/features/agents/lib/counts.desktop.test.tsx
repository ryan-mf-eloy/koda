import { MemoryRouter } from 'react-router';
import { OverviewSection } from '../sections/OverviewSection';
import { TeamPanel } from '../list/TeamPanel';
import { HomeFilesTab } from '../home/HomeFilesTab';
import { HomeOverviewTab } from '../home/HomeOverviewTab';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type * as AgentStore from '../store/use-agents';
import type * as TargetModule from '@/services/target';
import { TooltipProvider } from '@/design-system/primitives';
import type { AgentView } from '@/services';
import { initI18n } from '@/shared/i18n';
import en from '../i18n/en.json';
import ptBR from '../i18n/pt-BR.json';
import { EditorPreviewPanel } from '../editor/EditorPreviewPanel';
import { DraftProvider } from '../store/draft-context';
import { createDraftStore } from '../store/draft-store';
import { countText, knownMemoryCount } from './counts';

/**
 * The desktop build has no memory list yet (L11, M4); the Core's `counts.memory` is a literal 0.
 * No screen may print "0 memories" for it (adv-m3 round 2, N15; AGENTS.md rule 12).
 */
vi.mock('@/services/target', async (original) => ({
  ...(await original<typeof TargetModule>()),
  KODA_TARGET: 'desktop',
}));

initI18n({ agents: { en, 'pt-BR': ptBR } }, 'en');

const MASCOT = { seed: 's', shape: 'circle', hue: 'coral', accessory: 'none' } as const;
const view = {
  id: 'nova',
  name: 'Nova',
  role: 'Researcher',
  description: '',
  mascot: MASCOT,
  mood: 'idle',
  providerId: 'anthropic',
  modelId: 'claude-sonnet-5-5',
  effort: 'medium',
  memory: [],
  tools: [],
  routines: [],
  artifacts: [],
  knowledge: [],
  skills: [],
  recentActivity: [],
  contextUsage: null,
  storage: { usedBytes: 0, limitBytes: null, breakdown: {} },
  coreId: 'agt_01JM0CK0000000000000000001',
  rev: 1,
  state: 'active',
  usageKnown: false,
} as unknown as AgentView;

describe('memory count without a source (desktop)', () => {
  it('is unknown for an empty list and the length for a filled one', () => {
    expect(knownMemoryCount([])).toBeNull();
    expect(knownMemoryCount([{}])).toBe(1);
    expect(countText(knownMemoryCount([]), String)).toBe('—');
  });
  it('shows "—" on the editor preview, not "0 memories"', () => {
    render(
      <TooltipProvider>
        <DraftProvider store={createDraftStore(view)}>
          <EditorPreviewPanel />
        </DraftProvider>
      </TooltipProvider>,
    );
    expect(screen.queryByText(/0 memories/)).toBeNull();
    expect(screen.getByText('Memory').parentElement?.textContent).toContain('—');
  });
});

const team: AgentView[] = [];
vi.mock('../store/use-agents', async (importOriginal) => ({
  ...(await importOriginal<typeof AgentStore>()),
  useAgentList: () => ({ status: 'ready', data: team }),
}));

const measured = {
  ...view,
  id: 'delta',
  stats: {
    messages: 0,
    tasksDone: 0,
    tokensThisWeek: 812,
    billedThisWeekUsd: 1.5,
    equivalentThisWeekUsd: 0,
    costPartial: false,
    tokensByDay: [0, 0, 0, 0, 0, 0, 812],
  },
};

function overview(agent: AgentView) {
  return (
    <MemoryRouter>
      <TooltipProvider>
        <DraftProvider store={createDraftStore(agent)}>
          <OverviewSection onSelectSection={() => undefined} />
        </DraftProvider>
      </TooltipProvider>
    </MemoryRouter>
  );
}

describe('L10 §5.6.3: agent reports on desktop', () => {
  it('keeps four unknown figures, without a fabricated flat trend or active routine count', () => {
    render(overview(view));
    expect(screen.getAllByText('—')).toHaveLength(4);
    expect(screen.queryByLabelText(en.overview.tokensTrend)).toBeNull();
    expect(screen.queryByText('0 active routines')).toBeNull();
    expect(screen.getByRole('button', { name: en.sections.routines })).toBeEnabled();
  });
  it('preserves measured zeros and a real trend', () => {
    render(overview(measured));
    expect(screen.getAllByText('0')).toHaveLength(2);
    expect(screen.getByText('812')).toBeInTheDocument();
    expect(screen.getByLabelText(en.overview.tokensTrend)).toBeInTheDocument();
  });
  it('does not sum partial team data as though every agent reported', () => {
    team.splice(0, team.length, measured, view);
    const panel = () => (
      <MemoryRouter>
        <TooltipProvider>
          <TeamPanel />
        </TooltipProvider>
      </MemoryRouter>
    );
    const result = render(panel());
    expect(screen.getAllByText('—')).toHaveLength(2);
    expect(screen.queryByText('812')).toBeNull();
    team.pop();
    result.rerender(panel());
    expect(screen.getByText('812')).toBeInTheDocument();
  });
  it('distinguishes an unserved agent collection from an empty one', () => {
    render(
      <MemoryRouter>
        <TooltipProvider>
          <HomeOverviewTab agent={view} tasks={[]} tasksUnavailable />
          <HomeFilesTab agent={view} />
        </TooltipProvider>
      </MemoryRouter>,
    );
    expect(screen.queryByText(en.home.noRoutines)).toBeNull();
    expect(screen.queryByText(en.home.noKnowledge)).toBeNull();
    expect(screen.queryByText(en.home.noArtifacts)).toBeNull();
  });
});
