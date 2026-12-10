import { ClipboardList } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Button } from '@/design-system/primitives';
import { cn } from '@/shared/lib/cn';
import { BlockCard } from '../BlockCard';
import type { FormBlockData } from '../types';
import { useBlocksT } from '../use-blocks-t';
import { useControlledBlock } from '../use-controlled-block';
import { FormField } from './FormField';
import { FormSummary } from './FormSummary';
import { initialValues, validateForm, type FieldValue, type FormErrors } from './form-values';

export interface FormBlockProps {
  block: FormBlockData;
  onChange?: (next: FormBlockData) => void;
  /** Tighter variant for the request pinned above the composer. */
  compact?: boolean;
}

/** The agent asks for structured input. Validates on submit; then shows a read-only summary. */
export function FormBlock({ block: input, onChange, compact }: FormBlockProps) {
  const { t } = useBlocksT();
  const [block, update] = useControlledBlock(input, onChange);
  const [values, setValues] = useState(() => initialValues(block.fields));
  const [errors, setErrors] = useState<FormErrors>({});
  const fieldId = (id: string) => `${block.id}-${id}`;

  const change = (id: string, value: FieldValue) => {
    setValues((current) => ({ ...current, [id]: value }));
    if (errors[id]) setErrors(({ [id]: _fixed, ...rest }) => rest);
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const found = validateForm(block.fields, values);
    setErrors(found);
    const first = block.fields.find((field) => found[field.id]);
    if (first) {
      const element = document.getElementById(fieldId(first.id));
      (element?.matches('fieldset') ? element.querySelector('button') : element)?.focus();
      return;
    }
    update({ ...block, submitted: true });
  };

  if (block.submitted) {
    return (
      <FormSummary
        title={block.title}
        fields={block.fields}
        values={values}
        compact={compact}
        onEdit={() => update({ ...block, submitted: false })}
      />
    );
  }

  const errorCount = Object.keys(errors).length;

  return (
    <BlockCard tone="warning" narrow={!compact}>
      <form noValidate onSubmit={submit} aria-label={block.title} className="flex flex-col">
        <div className={cn('flex flex-col gap-1 pr-4 pl-5', compact ? 'pt-3' : 'pt-4')}>
          <p className="flex items-center gap-1.5 text-2xs font-medium text-warning">
            <ClipboardList strokeWidth={1.75} className="size-3.5" aria-hidden />
            {t('form.needed')}
          </p>
          <h3 className="text-base font-medium text-fg">{block.title}</h3>
          {block.description ? (
            <p className="text-sm text-fg-secondary">{block.description}</p>
          ) : null}
        </div>
        <div className={cn('flex flex-col pr-4 pl-5', compact ? 'gap-3 py-3' : 'gap-4 py-4')}>
          {block.fields.map((field) => (
            <FormField
              key={field.id}
              field={field}
              id={fieldId(field.id)}
              value={values[field.id]}
              error={errors[field.id] ? t('form.required') : undefined}
              onChange={(value) => change(field.id, value)}
            />
          ))}
        </div>
        <div className="flex items-center justify-end gap-3 border-t border-line py-2.5 pr-3 pl-5">
          {errorCount > 0 ? (
            <p className="mr-auto text-xs text-danger" aria-live="polite">
              {t('form.fixErrors', { count: errorCount })}
            </p>
          ) : null}
          <Button type="submit" variant="primary">
            {block.submitLabel}
          </Button>
        </div>
      </form>
    </BlockCard>
  );
}
