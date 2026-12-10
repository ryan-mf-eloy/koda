import { useMemo, useState } from 'react';
import type { TaskStatus, WorkflowState } from '@/domain';
import { usage } from '../../lib/workflow';
import { useTasksStore } from '../../store/tasks-store';
import { useWorkflowStore } from '../../store/workflow-store';
import { DeleteStateDialog } from './DeleteStateDialog';
import { KindSection, type EditingId } from './KindSection';

/** Needs you first (set by agents), then every kind the team can shape, in board order. */
const kinds: TaskStatus[] = [
  'needs-you',
  'backlog',
  'planned',
  'in-progress',
  'in-review',
  'done',
  'cancelled',
];

/** The Statuses tab: one section per kind of state. */
export function StatusesTab() {
  const states = useWorkflowStore((store) => store.states);
  const tasks = useTasksStore((store) => store.tasks);
  const counts = useMemo(() => usage(tasks, { states }).byState, [tasks, states]);
  const [editing, setEditing] = useState<{ kind: TaskStatus; id: EditingId } | null>(null);
  const [deleting, setDeleting] = useState<WorkflowState | null>(null);

  return (
    <div className="flex flex-col gap-7">
      {kinds.map((kind) => (
        <KindSection
          key={kind}
          kind={kind}
          counts={counts}
          editingId={editing?.kind === kind ? editing.id : null}
          onEditingChange={(id) => setEditing(id ? { kind, id } : null)}
          onDelete={setDeleting}
        />
      ))}
      <DeleteStateDialog
        state={deleting}
        count={deleting ? (counts[deleting.id] ?? 0) : 0}
        onClose={() => setDeleting(null)}
      />
    </div>
  );
}
