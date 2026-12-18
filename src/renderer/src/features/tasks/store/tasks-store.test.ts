import { beforeEach, describe, expect, it } from 'vitest';
import type { Task } from '@/domain';
import { emptyFilters, filterTasks, groupTasks, toggleFilter, UNASSIGNED } from '../lib/filters';
import { eventCode, isOverdue, nextTaskKey, parseEvent, pickAssignee } from '../lib/meta';
import { moveTask } from '../lib/move';
import { useTasksStore } from './tasks-store';

function task(id: string, status: Task['status'], extra: Partial<Task> = {}): Task {
  return {
    id,
    key: `KODA-${id.replace(/\D/g, '') || 1}`,
    title: `Task ${id}`,
    description: '',
    status,
    priority: 'medium',
    labels: [],
    subtasks: [],
    links: [],
    events: [],
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...extra,
  };
}

const ids = (tasks: Task[]) => tasks.map((item) => item.id);
const column = (tasks: Task[], status: Task['status']) =>
  ids(tasks.filter((item) => item.status === status));

describe('moveTask', () => {
  const board = [
    task('a', 'planned'),
    task('b', 'planned'),
    task('c', 'planned'),
    task('d', 'in-progress'),
    task('e', 'in-progress'),
  ];

  it('reorders within a column', () => {
    const next = moveTask(board, 'c', 'planned', 'a');
    expect(column(next, 'planned')).toEqual(['c', 'a', 'b']);
  });

  it('moves to the end of a column when there is no neighbour', () => {
    const next = moveTask(board, 'a', 'planned', null);
    expect(column(next, 'planned')).toEqual(['b', 'c', 'a']);
  });

  it('moves between columns before a given card', () => {
    const next = moveTask(board, 'b', 'in-progress', 'e');
    expect(column(next, 'planned')).toEqual(['a', 'c']);
    expect(column(next, 'in-progress')).toEqual(['d', 'b', 'e']);
    expect(next.find((item) => item.id === 'b')?.status).toBe('in-progress');
  });

  it('moves into an empty column', () => {
    const next = moveTask(board, 'a', 'done', null);
    expect(column(next, 'done')).toEqual(['a']);
  });

  it('ignores a neighbour from another column and appends instead', () => {
    const next = moveTask(board, 'a', 'in-progress', 'b');
    expect(column(next, 'in-progress')).toEqual(['d', 'e', 'a']);
  });

  it('returns the same array when nothing changes', () => {
    expect(moveTask(board, 'b', 'planned', 'c')).toBe(board);
    expect(moveTask(board, 'zzz', 'planned', null)).toBe(board);
  });
});

describe('useTasksStore', () => {
  beforeEach(() => {
    useTasksStore.setState({ tasks: [], agents: [], seeded: false });
    useTasksStore
      .getState()
      .seed([task('t1', 'planned'), task('t2', 'planned'), task('t3', 'in-review')], []);
  });

  it('seeds once and keeps local edits afterwards', () => {
    useTasksStore.getState().update('t1', { title: 'Renamed' });
    useTasksStore.getState().seed([task('t9', 'done')], []);
    expect(useTasksStore.getState().tasks.find((item) => item.id === 't1')?.title).toBe('Renamed');
  });

  it('L20 §9.4 and L30 §5.3 keep a newly assigned issue visible after the board has loaded', () => {
    const { seed, update } = useTasksStore.getState();
    update('t1', { title: 'Local edit' });
    const assigned = task('tsk_1', 'planned', { assigneeAgentId: 'nova' });
    seed([assigned], []);
    const rows = () => useTasksStore.getState().tasks;
    expect(rows().find((t) => t.id === 't1')?.title).toBe('Local edit');
    expect(rows().filter((t) => t.id === assigned.id)).toEqual([assigned]);
    update(assigned.id, { title: 'Changed on board' });
    seed([assigned], []);
    expect(rows().filter((t) => t.id === assigned.id)).toEqual([
      expect.objectContaining({ title: 'Changed on board' }),
    ]);
  });

  it('L20 §9.4 applies each external reassignment once and preserves board changes', () => {
    const { seed, update, move } = useTasksStore.getState();
    const event = (id: string, agent: string) => ({
      id,
      text: eventCode.assigned(agent),
      at: '2026-01-04T00:00:00.000Z',
      actor: { kind: 'user' as const },
    });
    const first = event('evt_1', 'nova');
    const assigned = task('tsk_1', 'planned', { assigneeAgentId: 'nova', events: [first] });
    useTasksStore.setState({ tasks: [assigned] });
    move(assigned.id, 'in-review', null);
    update(assigned.id, { title: 'Board edit', assigneeAgentId: 'local' });
    seed([assigned], []);
    const current = () => useTasksStore.getState().tasks[0];
    expect(current()?.assigneeAgentId).toBe('local');
    const prior = current()?.events ?? [];
    const later = event('evt_2', 'rune');
    const next = {
      ...assigned,
      assigneeAgentId: 'rune',
      events: [first, later],
      updatedAt: later.at,
    };
    seed([next], []);
    seed([next], []);
    expect(current()).toMatchObject({
      title: 'Board edit',
      status: 'in-review',
      assigneeAgentId: 'rune',
      events: [...prior, later],
    });
  });

  it('records a status event when a card changes column', () => {
    useTasksStore.getState().move('t1', 'in-review', 't3');
    const moved = useTasksStore.getState().tasks.find((item) => item.id === 't1')!;
    expect(moved.status).toBe('in-review');
    expect(moved.events.at(-1)?.text).toBe(eventCode.status('in-review'));
    expect(column(useTasksStore.getState().tasks, 'in-review')).toEqual(['t1', 't3']);
  });

  it('does not log an event when reordering inside a column', () => {
    useTasksStore.getState().move('t2', 'planned', 't1');
    const state = useTasksStore.getState();
    expect(column(state.tasks, 'planned')).toEqual(['t2', 't1']);
    expect(state.tasks.find((item) => item.id === 't2')?.events).toHaveLength(0);
  });

  it('adds tasks with the next key on top', () => {
    const created = useTasksStore.getState().add({
      title: 'New',
      description: '',
      priority: 'high',
      labels: ['design'],
      status: 'planned',
    });
    expect(created.key).toBe('KODA-4');
    expect(useTasksStore.getState().tasks[0]?.id).toBe(created.id);
  });

  it('adds comments and toggles subtasks', () => {
    const store = useTasksStore.getState();
    store.addSubtask('t1', 'Write tests');
    const subtask = useTasksStore.getState().tasks[0]!.subtasks[0]!;
    store.toggleSubtask('t1', subtask.id);
    store.comment('t1', 'Looks good');
    const updated = useTasksStore.getState().tasks[0]!;
    expect(updated.subtasks[0]?.done).toBe(true);
    expect(updated.events.at(-1)?.text).toBe('Looks good');
  });
});

describe('filters', () => {
  const tasks = [
    task('1', 'planned', { assigneeAgentId: 'rune', priority: 'high', labels: ['checkout'] }),
    task('2', 'in-progress', { priority: 'low', labels: ['design'], source: 'github' }),
    task('3', 'done', { assigneeAgentId: 'rune', labels: ['checkout'] }),
    task('4', 'cancelled', { title: 'Localize checkout' }),
  ];
  const base = { filters: emptyFilters, query: '', showClosed: true };

  it('hides closed tasks unless asked', () => {
    expect(ids(filterTasks(tasks, { ...base, showClosed: false }))).toEqual(['1', '2']);
  });

  it('combines filters with AND across keys and OR within a key', () => {
    let filters = toggleFilter(emptyFilters, 'assignees', 'rune');
    expect(ids(filterTasks(tasks, { ...base, filters }))).toEqual(['1', '3']);
    filters = toggleFilter(filters, 'assignees', UNASSIGNED);
    expect(ids(filterTasks(tasks, { ...base, filters }))).toEqual(['1', '2', '3', '4']);
    filters = toggleFilter(filters, 'priorities', 'high');
    expect(ids(filterTasks(tasks, { ...base, filters }))).toEqual(['1']);
  });

  it('toggles a value off again', () => {
    const on = toggleFilter(emptyFilters, 'labels', 'design');
    expect(toggleFilter(on, 'labels', 'design').labels).toEqual([]);
  });

  it('treats tasks without a source as Koda tasks', () => {
    const filters = toggleFilter(emptyFilters, 'sources', 'koda');
    expect(ids(filterTasks(tasks, { ...base, filters }))).toEqual(['1', '3', '4']);
  });

  it('searches titles, keys and labels', () => {
    expect(ids(filterTasks(tasks, { ...base, query: 'localize' }))).toEqual(['4']);
    expect(ids(filterTasks(tasks, { ...base, query: 'koda-2' }))).toEqual(['2']);
    expect(ids(filterTasks(tasks, { ...base, query: 'design' }))).toEqual(['2']);
  });

  it('groups in a fixed order and drops empty groups', () => {
    expect(groupTasks(tasks, 'status').map((group) => group.id)).toEqual([
      'planned',
      'in-progress',
      'done',
      'cancelled',
    ]);
    expect(groupTasks(tasks, 'assignee', ['nova', 'rune']).map((group) => group.id)).toEqual([
      'rune',
      UNASSIGNED,
    ]);
  });
});

describe('task helpers', () => {
  it('finds the next key', () => {
    expect(nextTaskKey([{ key: 'KODA-41' }, { key: 'KODA-9' }])).toBe('KODA-42');
  });

  it('flags overdue open tasks only', () => {
    const now = new Date('2026-03-02T00:00:00Z');
    const dueAt = '2026-03-01T00:00:00Z';
    expect(isOverdue({ dueAt, status: 'planned' }, now)).toBe(true);
    expect(isOverdue({ dueAt, status: 'done' }, now)).toBe(false);
  });

  it('lets Nova pick by label', () => {
    expect(pickAssignee(['bug', 'design'])).toBe('pixel');
    expect(pickAssignee([])).toBe('rune');
  });

  it('parses event codes', () => {
    expect(parseEvent(eventCode.status('done'))).toEqual({ kind: 'status', stateId: 'done' });
    expect(parseEvent(eventCode.assigned('rune'))).toEqual({ kind: 'assigned', agentId: 'rune' });
    expect(parseEvent('plain words')).toEqual({ kind: 'text', text: 'plain words' });
  });
});
