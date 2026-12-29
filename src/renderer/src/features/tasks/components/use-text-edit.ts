import { useState } from 'react';
import type { TaskView } from '@/services';
import { editTask } from '../store/task-commands';

export interface TextEdit {
  /** What the user is typing; null while the field shows the saved text. */
  draft: string | null;
  /** Someone else changed the text since the user began. */
  changed: boolean;
  saving: boolean;
  begin: () => void;
  change: (text: string) => void;
  cancel: () => void;
  save: () => Promise<void>;
}

/**
 * Edits the title or the description. What was typed is never lost: a refusal keeps it, and a text
 * that changed elsewhere meanwhile is only replaced by a second save, after the user was told.
 */
export function useTextEdit(task: TaskView, field: 'title' | 'description'): TextEdit {
  const saved = task[field];
  const [draft, setDraft] = useState<string | null>(null);
  /** The saved text the user knows about. */
  const [known, setKnown] = useState(saved);
  const [told, setTold] = useState(false);
  const [saving, setSaving] = useState(false);
  const changed = draft !== null && !saving && (told || saved !== known);

  const close = () => {
    setDraft(null);
    setTold(false);
  };
  const begin = () => {
    if (draft !== null) return;
    setKnown(saved);
    setDraft(saved);
  };
  const save = async () => {
    if (draft === null || saving) return;
    const next = draft.trim();
    if ((field === 'title' && !next) || next === saved) return close();
    if (saved !== known) {
      setKnown(saved);
      setTold(true);
      return;
    }
    setSaving(true);
    const done = await editTask(task.id, { [field]: next }, task.version);
    setSaving(false);
    if (done) close();
  };
  return {
    draft,
    changed,
    saving,
    begin,
    change: (text) => {
      if (draft === null) setKnown(saved);
      setDraft(text);
    },
    cancel: close,
    save,
  };
}
