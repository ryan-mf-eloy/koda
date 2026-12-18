import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { it, expect } from 'vitest';
import { DataLayerProvider } from '@/services';
import { codePeer, exampleRepo } from '@/services/data/code-test-peer';
import { IssueDrawer } from './IssueDrawer';

it('L20 §9: a deep link reads its own issue and a route change cannot reuse its link or comment count', async () => {
  const calls: number[] = [];
  const peer = codePeer({
    getIssue: async ({ number }) => {
      calls.push(number);
      return {
        repoId: exampleRepo.id,
        number,
        title: 'Issue ' + number,
        body: 'Body ' + number,
        author: 'Author',
        labels: [],
        createdAt: '2026-01-01T00:00:00Z',
        source: 'gitlab',
        state: 'open',
        comments: [],
        ...(number === 23 ? { url: 'https://git.example.org/issue/23', commentCount: 3 } : {}),
      };
    },
  });
  const tree = (number: number) => (
    <MemoryRouter>
      <DataLayerProvider layer={peer.layer}>
        <IssueDrawer repo={exampleRepo} number={number} onClose={() => undefined} />
      </DataLayerProvider>
    </MemoryRouter>
  );
  try {
    const view = render(tree(23));
    expect(await screen.findByRole('link', { name: 'issues.openInBrowser' })).toHaveAttribute(
      'href',
      'https://git.example.org/issue/23',
    );
    expect(screen.getByText('issues.partial')).toBeTruthy();
    view.rerender(tree(42));
    await waitFor(() => expect(screen.getByText('Body 42')).toBeTruthy());
    expect(screen.queryByRole('link', { name: 'issues.openInBrowser' })).toBeNull();
    expect(screen.queryByText('issues.partial')).toBeNull();
    expect(calls).toEqual([23, 42]);
  } finally {
    peer.layer.dispose();
    peer.core.dispose();
  }
});
