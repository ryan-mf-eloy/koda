import type { PullRequest } from '@/domain';
import { openedPullRequest, withOpenedPulls } from './opened-pull';

const input = {
  repoId: 'acme-web',
  number: 413,
  branch: 'fix/safari-pay-tap',
  baseBranch: 'main',
  commitMessages: [
    'Fix first tap on Pay\n\nDrops pointer-events: none during the transition.',
    'Add test',
  ],
  author: 'Maya Costa',
  added: 12,
  removed: 3,
  filesChanged: 2,
  at: '2026-12-10T12:00:00Z',
};

describe('openedPullRequest', () => {
  it('takes the title and body from the newest commit', () => {
    const pr = openedPullRequest(input);
    expect(pr.title).toBe('Fix first tap on Pay');
    expect(pr.body).toBe('Drops pointer-events: none during the transition.');
    expect(pr).toMatchObject({
      number: 413,
      state: 'open',
      sourceBranch: 'fix/safari-pay-tap',
      commits: 2,
    });
  });

  it('lists the commits as the body when the newest has none, and queues CI', () => {
    const pr = openedPullRequest({
      ...input,
      commitMessages: ['Fix first tap on Pay', 'Add test'],
    });
    expect(pr.body).toBe('- Fix first tap on Pay\n- Add test');
    expect(pr.checks.map((check) => check.status)).toEqual(['queued']);
  });

  it('falls back to the branch name without commits', () => {
    expect(openedPullRequest({ ...input, commitMessages: [] }).title).toBe('fix/safari-pay-tap');
  });
});

describe('withOpenedPulls', () => {
  it('appends opened pull requests and skips numbers the fixtures already use', () => {
    const fixture = openedPullRequest({ ...input, number: 412 }) satisfies PullRequest;
    const opened = [openedPullRequest(input), openedPullRequest({ ...input, number: 412 })];
    expect(withOpenedPulls([fixture], opened).map((pr) => pr.number)).toEqual([412, 413]);
  });
});
