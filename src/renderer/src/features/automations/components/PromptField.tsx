import { Braces } from 'lucide-react';
import { useId, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, Field, Menu, MenuItem, Textarea } from '@/design-system/primitives';
import { promptVariables } from '../lib/draft';

export interface PromptFieldProps {
  value: string;
  onChange: (prompt: string) => void;
}

/** Instructions textarea with a menu that inserts `{{variables}}` at the cursor. */
export function PromptField({ value, onChange }: PromptFieldProps) {
  const { t } = useTranslation('automations');
  const id = useId();
  const area = useRef<HTMLTextAreaElement>(null);

  const insert = (variable: string) => {
    const element = area.current;
    const start = element?.selectionStart ?? value.length;
    const end = element?.selectionEnd ?? value.length;
    const next = `${value.slice(0, start)}${variable}${value.slice(end)}`;
    onChange(next);
    requestAnimationFrame(() => {
      element?.focus();
      element?.setSelectionRange(start + variable.length, start + variable.length);
    });
  };

  return (
    <Field label={t('form.prompt')} htmlFor={id}>
      <div className="relative">
        <Textarea
          id={id}
          ref={area}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder={t('form.promptPlaceholder')}
          autoGrow
          minRows={4}
          maxRows={12}
          className="pb-9 text-sm leading-5"
        />
        <div className="absolute bottom-1.5 left-1.5">
          <Menu
            side="top"
            trigger={
              <Button
                size="sm"
                variant="ghost"
                icon={<Braces strokeWidth={1.75} />}
                className="text-fg-muted"
              >
                {t('form.variables')}
              </Button>
            }
          >
            {promptVariables.map((variable) => (
              <MenuItem key={variable} onSelect={() => insert(variable)}>
                <span className="font-mono text-xs">{variable}</span>
              </MenuItem>
            ))}
          </Menu>
        </div>
      </div>
    </Field>
  );
}
