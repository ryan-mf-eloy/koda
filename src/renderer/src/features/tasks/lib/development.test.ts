import { describe, expect, it } from 'vitest';
import type { Task, TaskWorkflow } from '@/domain';
import { branchName, nextAutomation, simulateDevelopment, upcomingTriggers } from './development';

const workflow: Pick<TaskWorkflow, 'states' | 'rules'> = {
  states: [
    { id: 'planned', category: 'planned', hue: null },
    { id: 'in-progress', category: 'in-progress', hue: 85 },
    { id: 'in-review', category: 'in-review', hue: 245 },
    { id: 'staging', name: 'Staging', category: 'in-review', hue: 300 },
  ],
  rules: [
    { trigger: 'branch-created', stateId: 'in-progress' },
    { trigger: 'pr-opened', stateId: 'in-review' },
    { trigger: 'review-requested', stateId: 'in-review' },
    { trigger: 'pr-merged', stateId: 'staging' },
  ],
};

const base = { key: 'KODA-41', title: 'Pay button ignores first tap on Safari' };

describe('development helpers', () => {
  it('names branches <owner>/<key>-<slug> within 48 characters', () => {
    const name = branchName(base, 'rune');
    expect(name.startsWith('rune/koda-41-pay-button')).toBe(true);
    expect(name.length).toBeLessThanOrEqual(48);
    expect(name.endsWith('-')).toBe(false);
  });

  it('tells the next automatic move from where the work stands', () => {
    const planned = { status: 'planned' } as Task;
    expect(nextAutomation(planned, workflow)).toMatchObject({
      trigger: 'branch-created',
      state: { id: 'in-progress' },
    });
    const inReview = {
      ...base,
      status: 'in-review',
      development: simulateDevelopment({ ...base }, 'pr-opened'),
    } as Task;
    // Review requested would not move it (already in review), so the merge is next.
    expect(nextAutomation(inReview, workflow)).toMatchObject({
      trigger: 'pr-merged',
      state: { id: 'staging' },
    });
    const merged = {
      ...inReview,
      development: simulateDevelopment(inReview, 'pr-merged'),
    } as Task;
    expect(nextAutomation(merged, workflow)).toBeNull();
  });

  it('simulates Git events on the pull request', () => {
    const opened = simulateDevelopment(base, 'pr-opened');
    expect(opened.branch?.name).toContain('koda-41');
    expect(opened.pull?.stage).toBe('open');
    const failing = simulateDevelopment({ ...base, development: opened }, 'checks-failed');
    expect(failing.pull).toMatchObject({ stage: 'open', checks: 'failing' });
    expect(simulateDevelopment({ ...base, development: failing }, 'pr-merged').pull?.stage).toBe(
      'merged',
    );
  });

  it('marks the pull request approved and lists approval before merging', () => {
    const approved = simulateDevelopment({ ...base, development: undefined }, 'pr-approved');
    expect(approved.pull).toMatchObject({ stage: 'approved', checks: 'passing' });
    expect(upcomingTriggers(approved)).toEqual(['pr-merged']);
    const waiting = simulateDevelopment({ ...base, development: undefined }, 'review-requested');
    expect(upcomingTriggers(waiting)).toEqual(['pr-approved', 'pr-merged']);
  });
});
