import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { TooltipProvider } from '@/design-system/primitives';
import { initI18n } from '@/shared/i18n';
import en from '../i18n/en.json';
import ptBR from '../i18n/pt-BR.json';
import { AgentsItem } from './AgentsItem';
import { NeedsYouItem } from './NeedsYouItem';
import { NotificationsItem } from './NotificationsItem';
import { TodayItem } from './TodayItem';

initI18n({ statusbar: { en, 'pt-BR': ptBR } }, 'en');

const shell = (node: React.ReactNode) =>
  render(
    <TooltipProvider>
      <MemoryRouter>{node}</MemoryRouter>
    </TooltipProvider>,
  );

describe('the running count is the snapshot’s (adv-m3 #7)', () => {
  it('shows the count of the snapshot while no row is known, and a dash while unknown', () => {
    const { rerender } = shell(<AgentsItem running={[]} count={4} />);
    expect(screen.getByRole('button', { name: /4 running/ })).toBeInTheDocument();
    rerender(
      <TooltipProvider>
        <MemoryRouter>
          <AgentsItem running={[]} count={null} />
        </MemoryRouter>
      </TooltipProvider>,
    );
    expect(screen.getByRole('button', { name: /— running/ })).toBeInTheDocument();
  });

  it('lists an agent the list does not know as an unnamed row that can still be stopped', () => {
    shell(
      <AgentsItem
        count={1}
        running={[
          {
            agentId: 'agt_x',
            mood: 'working',
            activity: 'Reading files',
            startedAt: Date.now() - 60_000,
            runId: 'run_1',
          },
        ]}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: /1 running/ }));
    expect(screen.getByText('An agent')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Stop' })).toBeInTheDocument();
  });
});

describe('needs you shows the Core’s count, not the page length (adv-m3 #7)', () => {
  it('says how many more there are than the rows', () => {
    shell(
      <NeedsYouItem
        count={51}
        pending={[{ id: 'apr:1', title: 'Allow shell?', href: '/inbox' }]}
      />,
    );
    expect(screen.getByRole('button', { name: /51/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /51/ }));
    expect(screen.getByText('50 more in the inbox')).toBeInTheDocument();
  });
});

describe('the bell follows status.notificationsUnread (adv-m3 #8)', () => {
  it('shows the unread dot and the count with a Coming soon body when no source serves the rows', () => {
    shell(<NotificationsItem unread={3} rows={undefined} agents={[]} />);
    const bell = screen.getByRole('button', { name: '3 unread notifications' });
    fireEvent.click(bell);
    expect(screen.getByText('3 unread notifications')).toBeInTheDocument();
    expect(screen.queryByText(/all caught up/i)).toBeNull();
  });

  it('says caught up only when the Core counts none', () => {
    shell(<NotificationsItem unread={0} rows={undefined} agents={[]} />);
    fireEvent.click(screen.getByRole('button', { name: 'Notifications' }));
    expect(screen.getByText(/caught up/)).toBeInTheDocument();
  });

  it('lists the rows the Core serves', () => {
    shell(
      <NotificationsItem
        unread={1}
        agents={[]}
        rows={[
          {
            id: 'inb_1',
            title: 'Nova finished',
            body: 'Report ready',
            href: '/inbox',
            at: new Date().toISOString(),
            read: false,
          },
        ]}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: '1 unread notifications' }));
    expect(screen.getByText('Nova finished')).toBeInTheDocument();
  });
});

describe('Today marks what is less than exact (adv-m3 #9)', () => {
  const chip = () => screen.getByRole('button', { name: /Today/ });

  it('is plain for a day measured in full', () => {
    shell(<TodayItem tokens={1_000} costUsd={1.5} unpricedRequests={0} estimatedRequests={0} />);
    expect(chip()).toHaveTextContent('$1.50');
    expect(chip()).not.toHaveTextContent('≥');
    expect(chip()).not.toHaveTextContent('~');
  });

  it('prefixes a partial sum with ≥ and says so in words', () => {
    shell(<TodayItem tokens={1_000} costUsd={1.5} unpricedRequests={9} estimatedRequests={0} />);
    expect(chip()).toHaveTextContent('≥$1.50');
    expect(within(chip()).getByText(/At least/)).toHaveClass('sr-only');
  });

  it('prefixes estimates with ~ and says so in words', () => {
    shell(<TodayItem tokens={1_000} costUsd={1.5} unpricedRequests={0} estimatedRequests={2} />);
    expect(chip()).toHaveTextContent('~$1.50');
    expect(within(chip()).getByText(/includes estimates/)).toHaveClass('sr-only');
  });
});
