import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import type { TaskStatus } from '@/domain';
import { Button, Input } from '@/design-system/primitives';
import { StateGlyph } from '../../components/StateGlyph';
import { palette } from '../../lib/workflow';
import { ColorSwatches } from '../components/ColorSwatches';
import { useEscape } from '../lib/use-escape';
import type { NameCheck } from '../lib/validate';

export interface StateDraft {
  name: string;
  description: string;
  hue: number | null;
}

export interface StateEditorProps {
  category: TaskStatus;
  initial: StateDraft;
  /** Validates the name; the editor shows the error inline. */
  check: (name: string) => NameCheck;
  onSave: (draft: StateDraft & { name: string }) => void;
  onCancel: () => void;
}

/** Inline form that replaces a state row while it is edited (or added). Enter saves, Esc cancels. */
export function StateEditor({ category, initial, check, onSave, onCancel }: StateEditorProps) {
  const { t } = useTranslation('tasks');
  const [draft, setDraft] = useState(initial);
  const [error, setError] = useState<NameCheck['error']>();
  const nameRef = useRef<HTMLInputElement>(null);
  const errorId = useId();

  useEffect(() => {
    // After a menu closes it restores focus to its trigger; take focus on the next frame.
    const frame = requestAnimationFrame(() => {
      nameRef.current?.focus();
      nameRef.current?.select();
    });
    return () => cancelAnimationFrame(frame);
  }, []);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const result = check(draft.name);
    if (result.error) {
      setError(result.error);
      nameRef.current?.focus();
      return;
    }
    onSave({ ...draft, name: result.name });
  };

  const formRef = useEscape<HTMLFormElement>(onCancel);

  return (
    <form ref={formRef} onSubmit={submit} className="flex flex-col gap-2.5 p-2">
      <div className="flex items-start gap-2">
        <span className="flex h-control-md w-6 shrink-0 items-center justify-center">
          <StateGlyph state={{ category, hue: draft.hue }} />
        </span>
        <div className="flex w-52 shrink-0 flex-col gap-1.5">
          <Input
            ref={nameRef}
            value={draft.name}
            onChange={(event) => {
              setDraft({ ...draft, name: event.target.value });
              setError(undefined);
            }}
            aria-label={t('workflow.statuses.name')}
            placeholder={t('workflow.statuses.namePlaceholder')}
            invalid={Boolean(error)}
            aria-describedby={error ? errorId : undefined}
            maxLength={40}
          />
          {error ? (
            <p id={errorId} role="alert" className="text-xs text-danger">
              {t(`workflow.statuses.errors.${error}`)}
            </p>
          ) : null}
        </div>
        <Input
          value={draft.description}
          onChange={(event) => setDraft({ ...draft, description: event.target.value })}
          aria-label={t('workflow.statuses.descriptionLabel')}
          placeholder={t('workflow.statuses.descriptionPlaceholder')}
          containerClassName="min-w-0 flex-1"
          maxLength={120}
        />
      </div>
      <div className="flex flex-wrap items-center gap-2 pl-8">
        <ColorSwatches
          value={draft.hue}
          onChange={(hue) => setDraft({ ...draft, hue })}
          hues={palette}
        />
        <span className="flex-1" />
        <Button type="button" variant="ghost" size="sm" onClick={onCancel}>
          {t('workflow.actions.cancel')}
        </Button>
        <Button type="submit" variant="primary" size="sm">
          {t('workflow.actions.save')}
        </Button>
      </div>
    </form>
  );
}
