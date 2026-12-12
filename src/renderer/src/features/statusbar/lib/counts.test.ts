import { needsYouCount, runningCount, todayMark, unreadCount } from './counts';

describe('status bar counts come from the snapshot (adv-m3 #7, #8)', () => {
  it('are unknown until the snapshot arrives', () => {
    expect(runningCount(undefined)).toBeNull();
    expect(needsYouCount(undefined, 3)).toBeNull();
    expect(unreadCount(undefined, 3)).toBeNull();
  });

  it('read the snapshot, not the length of a list', () => {
    expect(runningCount({ runningAgents: 4 })).toBe(4);
    expect(needsYouCount({ needsYou: 51 }, 0)).toBe(51);
    expect(unreadCount({ notificationsUnread: 7 }, 0)).toBe(7);
  });

  it('add only what the web fixtures hold on top of the Core', () => {
    expect(needsYouCount({ needsYou: 1 }, 2)).toBe(3);
    expect(unreadCount({ notificationsUnread: 0 }, 2)).toBe(2);
  });
});

describe('todayMark (adv-m3 #9)', () => {
  it('is empty for a day measured in full', () => {
    expect(todayMark({ unpricedRequests: 0, estimatedRequests: 0 })).toBe('');
  });
  it('marks a partial sum and estimates', () => {
    expect(todayMark({ unpricedRequests: 9, estimatedRequests: 0 })).toBe('≥');
    expect(todayMark({ unpricedRequests: 0, estimatedRequests: 2 })).toBe('~');
    expect(todayMark({ unpricedRequests: 1, estimatedRequests: 1 })).toBe('≥~');
  });
});
