import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Input } from '@/design-system/primitives';
import { SettingRow } from './SettingRow';

export interface NumberSettingProps {
  /** Row id; also the id of the field. */
  id: string;
  value: number | undefined;
  min: number;
  max: number;
  /** Text after the number, such as "minutes". */
  unit?: string;
  disabled?: boolean;
  /** Stores the number and answers whether the Core took it. */
  onSave: (value: number) => Promise<boolean>;
}

/**
 * A whole number that saves when the field is left or on Enter; Escape puts the stored one back.
 * What the Core refuses stays in the field, so the person can correct it.
 */
export function NumberSetting({ id, value, min, max, unit, disabled, onSave }: NumberSettingProps) {
  const { t, i18n } = useTranslation('settings');
  /** What was typed over `over`; a new stored value replaces it. */
  const [draft, setDraft] = useState<{ text: string; over: number | undefined; sent?: boolean }>();
  const [saving, setSaving] = useState(false);
  const [refused, setRefused] = useState(false);
  const stored = value === undefined ? '' : String(value);
  const text = draft && draft.over === value ? draft.text : stored;
  const number = /^\d+$/.test(text.trim()) ? Number(text) : Number.NaN;
  const invalid = text !== stored && !(number >= min && number <= max);
  const format = new Intl.NumberFormat(i18n.language).format;

  const commit = async () => {
    if (saving || invalid || draft?.sent || text.trim() === stored) return;
    setSaving(true);
    const saved = await onSave(number);
    setRefused(!saved);
    // Leaving the field before the new number is read back must not send it twice.
    if (saved) setDraft({ text, over: value, sent: true });
    setSaving(false);
  };

  return (
    <SettingRow
      id={id}
      htmlFor={`setting-${id}`}
      below={
        invalid ? (
          <p id={`setting-${id}-range`} role="alert" className="text-xs text-danger">
            {t('number.range', { min: format(min), max: format(max) })}
          </p>
        ) : null
      }
    >
      {value === undefined ? (
        <span className="text-xs text-fg-muted">{t('query.unavailable')}</span>
      ) : (
        <Input
          id={`setting-${id}`}
          inputMode="numeric"
          autoComplete="off"
          value={text}
          readOnly={saving}
          disabled={disabled}
          invalid={invalid || (refused && text !== stored)}
          aria-describedby={invalid ? `setting-${id}-range` : undefined}
          containerClassName={unit ? 'w-36' : 'w-24'}
          trailing={unit ? <span className="text-xs text-fg-muted">{unit}</span> : undefined}
          onChange={(event) => {
            setRefused(false);
            setDraft({ text: event.target.value, over: value });
          }}
          onBlur={() => void commit()}
          onKeyDown={(event) => {
            if (event.key === 'Enter') void commit();
            if (event.key === 'Escape') setDraft(undefined);
          }}
        />
      )}
    </SettingRow>
  );
}
