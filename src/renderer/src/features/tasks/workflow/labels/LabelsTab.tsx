import { Plus, Tags } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { useTranslation } from 'react-i18next';
import type { TaskLabel } from '@/domain';
import { Button, EmptyState, SearchInput, toast } from '@/design-system/primitives';
import { groupLabels, usage } from '../../lib/workflow';
import { useTasksStore } from '../../store/tasks-store';
import { useWorkflowStore } from '../../store/workflow-store';
import { RowCard } from '../components/RowCard';
import { SectionHeading } from '../components/SectionHeading';
import { checkLabelName, optionalText } from '../lib/validate';
import { DeleteLabelDialog } from './DeleteLabelDialog';
import { LabelEditor, type LabelDraft } from './LabelEditor';
import { LabelRow } from './LabelRow';

const NEW = '__new';

function matches(label: TaskLabel, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return [label.name, label.group ?? '', label.description ?? ''].some((text) =>
    text.toLowerCase().includes(q),
  );
}

/** The Labels tab: search, "New label", and the labels grouped like the label menus. */
export function LabelsTab() {
  const { t } = useTranslation('tasks');
  const labels = useWorkflowStore((store) => store.labels);
  const states = useWorkflowStore((store) => store.states);
  const { addLabel, updateLabel } = useWorkflowStore.getState();
  const tasks = useTasksStore((store) => store.tasks);
  const counts = useMemo(() => usage(tasks, { states }).byLabel, [tasks, states]);
  const groups = useMemo(
    () => [...new Set(labels.flatMap((label) => (label.group ? [label.group] : [])))].sort(),
    [labels],
  );
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<TaskLabel | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const newRef = useRef<HTMLButtonElement>(null);
  const sections = groupLabels(labels.filter((label) => matches(label, query)));

  // Focus goes back to where editing started once the editor closes.
  const close = (focusId: string) => {
    flushSync(() => setEditing(null));
    const target =
      focusId === NEW
        ? newRef.current
        : listRef.current?.querySelector<HTMLElement>(
            `[data-row-id="${CSS.escape(focusId)}"] [data-row-menu]`,
          );
    target?.focus();
  };

  const save = (label: TaskLabel | null, draft: LabelDraft & { name: string }) => {
    const values = {
      name: draft.name,
      hue: draft.hue,
      group: optionalText(draft.group),
      description: optionalText(draft.description),
    };
    if (!label) {
      const created = addLabel(values);
      toast({ title: t('workflow.labels.added', { name: created.name }), tone: 'success' });
      // The new label may be hidden by the search; clear it so the user sees what they made.
      if (!matches(created, query)) setQuery('');
      close(created.id);
      return;
    }
    updateLabel(label.id, values);
    close(label.id);
  };

  const editor = (label: TaskLabel | null) => (
    <LabelEditor
      initial={{
        name: label?.name ?? '',
        group: label?.group ?? '',
        description: label?.description ?? '',
        hue: label?.hue ?? 245,
      }}
      groups={groups}
      check={(name) => checkLabelName(labels, name, label?.id)}
      onSave={(draft) => save(label, draft)}
      onCancel={() => close(label?.id ?? NEW)}
    />
  );

  return (
    <div className="flex flex-col gap-7">
      <div className="flex items-center gap-2">
        <SearchInput
          value={query}
          onValueChange={setQuery}
          aria-label={t('workflow.labels.search')}
          placeholder={t('workflow.labels.search')}
          clearLabel={t('workflow.labels.noResults.clear')}
          containerClassName="flex-1"
        />
        <Button
          ref={newRef}
          variant="primary"
          icon={<Plus strokeWidth={1.75} />}
          onClick={() => setEditing(NEW)}
          disabled={editing === NEW}
        >
          {t('workflow.labels.new')}
        </Button>
      </div>
      {editing === NEW ? <RowCard>{<li>{editor(null)}</li>}</RowCard> : null}
      <div ref={listRef} className="flex flex-col gap-7">
        {sections.map((section) => {
          const id = `workflow-labels-${section.group ?? 'none'}`;
          return (
            <section key={section.group ?? ''} aria-labelledby={id} className="flex flex-col gap-2">
              <SectionHeading id={id} title={section.group ?? t('workflow.labels.ungrouped')} />
              <RowCard aria-labelledby={id}>
                {section.labels.map((label) => (
                  <li key={label.id} data-row-id={label.id}>
                    {editing === label.id ? (
                      editor(label)
                    ) : (
                      <LabelRow
                        label={label}
                        count={counts[label.name] ?? 0}
                        onEdit={() => setEditing(label.id)}
                        onDelete={() => setDeleting(label)}
                      />
                    )}
                  </li>
                ))}
              </RowCard>
            </section>
          );
        })}
      </div>
      {sections.length === 0 && editing !== NEW ? (
        query ? (
          <EmptyState
            size="sm"
            title={t('workflow.labels.noResults.title', { query: query.trim() })}
            description={t('workflow.labels.noResults.description')}
            action={
              <Button variant="secondary" onClick={() => setQuery('')}>
                {t('workflow.labels.noResults.clear')}
              </Button>
            }
          />
        ) : (
          <EmptyState
            size="sm"
            icon={<Tags strokeWidth={1.75} className="size-6 text-fg-muted" />}
            title={t('workflow.labels.empty.title')}
            description={t('workflow.labels.empty.description')}
          />
        )
      ) : null}
      <DeleteLabelDialog
        label={deleting}
        count={deleting ? (counts[deleting.name] ?? 0) : 0}
        onClose={() => setDeleting(null)}
      />
    </div>
  );
}
