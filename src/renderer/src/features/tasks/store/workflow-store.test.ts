import type { Task, TaskWorkflow } from '@/domain';
import {
  canRemoveState,
  groupLabels,
  normalizeLabel,
  ruleTarget,
  stateOf,
  usage,
  validStateName,
} from '../lib/workflow';
import { useTasksStore } from './tasks-store';
import { useWorkflowStore } from './workflow-store';

const taskWorkflow: TaskWorkflow = {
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
  labels: [
    { id: 'lb-bug', name: 'bug', hue: 25, group: 'type' },
    { id: 'lb-feature', name: 'feature', hue: 245, group: 'type' },
    { id: 'lb-chore', name: 'chore', hue: 190, group: 'type' },
    { id: 'lb-checkout', name: 'checkout', hue: 155, group: 'area' },
    { id: 'lb-design', name: 'design', hue: 350 },
  ],
  rules: [
    { trigger: 'pr-draft', stateId: null },
    { trigger: 'pr-merged', stateId: 'staging' },
    { trigger: 'checks-failed', stateId: null },
  ],
};

const task = (id: string, patch: Partial<Task>): Task => ({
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

beforeEach(() => {
  useWorkflowStore.setState({ ...structuredClone(taskWorkflow), seeded: true });
  useTasksStore.setState({
    tasks: [
      task('a', { status: 'in-review', stateId: 'staging', labels: ['bug', 'checkout'] }),
      task('b', { status: 'in-review', labels: ['bug'] }),
      task('c', { status: 'done' }),
    ],
  });
});

describe('workflow helpers', () => {
  it('resolves a task to its state, falling back to the first state of its kind', () => {
    const { states } = useWorkflowStore.getState();
    const [a, b] = useTasksStore.getState().tasks;
    expect(stateOf(a!, states).id).toBe('staging');
    expect(stateOf(b!, states).id).toBe('in-review');
    expect(stateOf({ status: 'done', stateId: 'gone' }, states).id).toBe('done');
  });

  it('counts tasks per state and per label', () => {
    const { byState, byLabel } = usage(useTasksStore.getState().tasks, useWorkflowStore.getState());
    expect(byState).toEqual({ staging: 1, 'in-review': 1, done: 1 });
    expect(byLabel).toEqual({ bug: 2, checkout: 1 });
  });

  it('only lets a state go when its kind keeps another one', () => {
    const { states } = useWorkflowStore.getState();
    expect(canRemoveState(states, 'staging')).toBe(true);
    expect(canRemoveState(states, 'done')).toBe(false);
    expect(canRemoveState(states, 'needs-you')).toBe(false);
  });

  it('rejects empty and duplicate state names', () => {
    const { states } = useWorkflowStore.getState();
    const name = (state: { id: string; name?: string }) => state.name ?? state.id;
    expect(validStateName(states, '  QA  check ', name)).toBe('QA check');
    expect(validStateName(states, ' ', name)).toBeNull();
    expect(validStateName(states, 'staging', name)).toBeNull();
    expect(validStateName(states, 'Staging', name, 'staging')).toBe('Staging');
  });

  it('normalises labels and groups them for menus', () => {
    expect(normalizeLabel('  Needs Design! ')).toBe('needs-design');
    const groups = groupLabels(useWorkflowStore.getState().labels);
    expect(groups[0]!.group).toBeNull();
    expect(groups.map((g) => g.group)).toEqual([null, 'area', 'type']);
    expect(groups[2]!.labels.map((l) => l.name)).toEqual(['bug', 'chore', 'feature']);
  });

  it('finds the state a trigger moves a task to', () => {
    const workflow = useWorkflowStore.getState();
    expect(ruleTarget(workflow, 'pr-merged', { status: 'in-review' })?.id).toBe('staging');
    expect(
      ruleTarget(workflow, 'pr-merged', { status: 'in-review', stateId: 'staging' }),
    ).toBeNull();
    expect(ruleTarget(workflow, 'pr-draft', { status: 'planned' })).toBeNull();
  });
});

describe('workflow store', () => {
  it('adds a state next to the others of its kind', () => {
    const added = useWorkflowStore
      .getState()
      .addState({ name: 'QA', category: 'in-review', hue: 190 });
    const ids = useWorkflowStore.getState().states.map((state) => state.id);
    expect(ids.indexOf(added.id)).toBe(ids.indexOf('staging') + 1);
    expect(ids.indexOf(added.id)).toBeLessThan(ids.indexOf('done'));
  });

  it('reorders only inside a kind', () => {
    useWorkflowStore.getState().reorderState('staging', 'in-review');
    let ids = useWorkflowStore.getState().states.map((state) => state.id);
    expect(ids.indexOf('staging')).toBe(ids.indexOf('in-review') - 1);
    useWorkflowStore.getState().reorderState('staging', 'done');
    ids = useWorkflowStore.getState().states.map((state) => state.id);
    expect(ids.indexOf('staging')).toBeLessThan(ids.indexOf('done'));
  });

  it('moves tasks and switches rules off when a state is removed', () => {
    useWorkflowStore.getState().removeState('staging');
    const [a] = useTasksStore.getState().tasks;
    expect(a).toMatchObject({ stateId: 'in-review', status: 'in-review' });
    const rule = useWorkflowStore.getState().rules.find((r) => r.trigger === 'pr-merged');
    expect(rule?.stateId).toBeNull();
    useWorkflowStore.getState().removeState('done');
    expect(useWorkflowStore.getState().states.some((state) => state.id === 'done')).toBe(true);
  });

  it('renames and removes a label on every task', () => {
    useWorkflowStore.getState().updateLabel('lb-bug', { name: 'defect' });
    expect(useTasksStore.getState().tasks.map((t) => t.labels)).toEqual([
      ['defect', 'checkout'],
      ['defect'],
      [],
    ]);
    useWorkflowStore.getState().removeLabel('lb-checkout');
    expect(useTasksStore.getState().tasks[0]!.labels).toEqual(['defect']);
  });

  it('sets what a trigger does', () => {
    useWorkflowStore.getState().setRule('checks-failed', 'needs-you');
    expect(
      useWorkflowStore.getState().rules.find((r) => r.trigger === 'checks-failed')?.stateId,
    ).toBe('needs-you');
  });
});
