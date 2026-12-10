import { beforeEach, describe, expect, it } from 'vitest';
import type { Task, TaskWorkflow } from '@/domain';
import { filterTasks, emptyFilters, groupTasks, toggleFilter } from '../lib/filters';
import { eventCode, eventState, labelHue } from '../lib/meta';
import { useTasksStore } from './tasks-store';
import { useWorkflowStore } from './workflow-store';

const workflow: TaskWorkflow = {
  states: [
    { id: 'backlog', category: 'backlog', hue: null },
    { id: 'needs-you', category: 'needs-you', hue: 75 },
    { id: 'planned', category: 'planned', hue: null },
    { id: 'in-progress', category: 'in-progress', hue: 85 },
    { id: 'in-review', category: 'in-review', hue: 245 },
    { id: 'staging', name: 'Staging', category: 'in-review', hue: 300 },
    { id: 'done', category: 'done', hue: 155 },
    { id: 'cancelled', category: 'cancelled', hue: null },
  ],
  labels: [{ id: 'lb-bug', name: 'bug', hue: 25, group: 'type' }],
  rules: [
    { trigger: 'pr-opened', stateId: 'in-review' },
    { trigger: 'pr-merged', stateId: 'staging' },
    { trigger: 'checks-failed', stateId: null },
  ],
};

const task = (id: string, patch: Partial<Task> = {}): Task => ({
  id,
  key: `KODA-${id}`,
  title: id,
  description: '',
  status: 'planned',
  priority: 'none',
  labels: [],
  subtasks: [],
  links: [],
  events: [],
  createdAt: '2026-12-01T00:00:00Z',
  updatedAt: '2026-12-01T00:00:00Z',
  ...patch,
});

const get = (id: string) => useTasksStore.getState().tasks.find((item) => item.id === id)!;

beforeEach(() => {
  useWorkflowStore.setState({ ...structuredClone(workflow), seeded: true });
  useTasksStore.setState({
    tasks: [
      task('a', { status: 'in-progress', assigneeAgentId: 'rune' }),
      task('b', { status: 'in-review' }),
      task('c', { status: 'in-review', stateId: 'staging' }),
    ],
    seeded: true,
  });
});

describe('moving between workflow states', () => {
  it('sets both the state and its kind when a card moves to a custom state', () => {
    useTasksStore.getState().move('b', 'staging', 'c');
    const moved = get('b');
    expect(moved.stateId).toBe('staging');
    expect(moved.status).toBe('in-review');
    expect(moved.events.at(-1)?.text).toBe(eventCode.status('staging'));
    expect(
      useTasksStore
        .getState()
        .tasks.filter((item) => item.stateId === 'staging')
        .map((item) => item.id),
    ).toEqual(['b', 'c']);
  });

  it('keeps the state and kind in step on update, whichever one is given', () => {
    useTasksStore.getState().update('a', { stateId: 'staging' });
    expect(get('a')).toMatchObject({ stateId: 'staging', status: 'in-review' });
    useTasksStore.getState().update('a', { status: 'done' });
    expect(get('a')).toMatchObject({ stateId: 'done', status: 'done' });
  });

  it('creates tasks in a chosen state', () => {
    const created = useTasksStore.getState().add({
      title: 'New',
      description: '',
      priority: 'none',
      labels: [],
      status: 'in-review',
      stateId: 'staging',
    });
    expect(created).toMatchObject({ stateId: 'staging', status: 'in-review' });
  });
});

describe('applyTrigger', () => {
  it('moves the task by the rule and logs the move with the event that caused it', () => {
    const applied = useTasksStore.getState().applyTrigger('a', 'pr-opened');
    expect(applied?.state.id).toBe('in-review');
    const moved = get('a');
    expect(moved.status).toBe('in-review');
    const last = moved.events.at(-1)!;
    expect(last).toMatchObject({ text: eventCode.status('in-review'), via: 'pr-opened' });
    expect(last.actor).toEqual({ kind: 'agent', agentId: 'rune' });
  });

  it('can be undone', () => {
    const applied = useTasksStore.getState().applyTrigger('b', 'pr-merged')!;
    expect(get('b').stateId).toBe('staging');
    applied.undo();
    expect(get('b')).toMatchObject({ status: 'in-review', stateId: undefined, events: [] });
  });

  it('does nothing when the rule is off or the task is already there', () => {
    expect(useTasksStore.getState().applyTrigger('a', 'checks-failed')).toBeNull();
    expect(useTasksStore.getState().applyTrigger('c', 'pr-merged')).toBeNull();
    expect(get('c').events).toHaveLength(0);
  });
});

describe('state-aware helpers', () => {
  it('filters by state and groups by state in workflow order', () => {
    const tasks = useTasksStore.getState().tasks;
    const states = workflow.states;
    const filters = toggleFilter(emptyFilters, 'states', 'staging');
    expect(
      filterTasks(tasks, { filters, query: '', showClosed: false, states }).map((t) => t.id),
    ).toEqual(['c']);
    expect(groupTasks(tasks, 'status', [], states).map((group) => group.id)).toEqual([
      'in-progress',
      'in-review',
      'staging',
    ]);
  });

  it('resolves activity codes by state id, and old codes by kind', () => {
    expect(eventState('staging', workflow.states)?.name).toBe('Staging');
    expect(eventState('in-review', workflow.states)?.id).toBe('in-review');
    expect(eventState('gone', workflow.states)).toBeUndefined();
  });

  it('colours labels from the catalogue and falls back to a stable hue', () => {
    expect(labelHue('bug', workflow.labels)).toBe(25);
    expect(labelHue('unknown', workflow.labels)).toBe(labelHue('unknown'));
  });
});
