import { act, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { TooltipProvider } from '@/design-system/primitives';
import { agents } from '@/mocks/agents';
import { useAgentLiveStore } from '@/shared/agents';
import { initI18n } from '@/shared/i18n';
import en from '../i18n/en.json';
import ptBR from '../i18n/pt-BR.json';
import { CurrentActivity } from './CurrentActivity';

initI18n({ agents: { en, 'pt-BR': ptBR } }, 'en');

const base = agents[0];
if (!base) throw new Error('no fixture agent');
const agent = { ...base, workingCount: 0 };

afterEach(() => useAgentLiveStore.getState().reset());

describe('CurrentActivity working count (adv-m3 #1)', () => {
  it('shows how many runs work now once the live feed says so', () => {
    render(
      <MemoryRouter>
        <TooltipProvider>
          <CurrentActivity agent={agent} onSelectSection={() => undefined} />
        </TooltipProvider>
      </MemoryRouter>,
    );
    expect(screen.queryByText(/tasks? running/)).toBeNull();
    act(() => useAgentLiveStore.getState().setLive(agent.id, { mood: 'working', workingCount: 2 }));
    expect(screen.getByText('2 tasks running')).toBeInTheDocument();
  });
});
