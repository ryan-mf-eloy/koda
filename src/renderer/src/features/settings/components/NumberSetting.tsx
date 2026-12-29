import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Input } from '@/design-system/primitives';
import { writeSettings } from '../lib/core-settings';
import { SettingRow } from './SettingRow';

export interface NumberSettingProps {
  /** Row id of the settings index. */
  id: string;
  /** Registry key (L26 §5.1). */
  settingKey: string;
  value: unknown;
  min: number;
  max: number;
  /** i18n key of the unit after the field; it gets `count`. */
  unit: string;
  disabled?: boolean;
}

/** A whole number of the registry. It saves on Enter or when the field loses focus. */
export function NumberSetting({
  id,
  settingKey,
  value,
  min,
  max,
  unit,
  disabled,
}: NumberSettingProps) {
  const { t } = useTranslation('settings');
  const [invalid, setInvalid] = useState(false);
  if (typeof value !== 'number')
    return (
      <SettingRow id={id}>
        <span className="text-xs text-fg-muted">{t('query.unavailable')}</span>
      </SettingRow>
    );
  const save = (input: HTMLInputElement) => {
    const next = input.valueAsNumber;
    const wrong = !Number.isInteger(next) || next < min || next > max;
    setInvalid(wrong);
    if (wrong || next === value) return;
    void writeSettings({ [settingKey]: next }).catch(() => {
      input.value = String(value);
    });
  };
  return (
    <SettingRow
      id={id}
      htmlFor={`setting-${id}`}
      below={
        invalid ? (
          <p id={`setting-${id}-error`} role="alert" className="text-xs text-danger">
            {t('number.range', { min, max })}
          </p>
        ) : null
      }
    >
      <Input
        id={`setting-${id}`}
        key={value}
        type="number"
        inputMode="numeric"
        min={min}
        max={max}
        step={1}
        defaultValue={value}
        disabled={disabled}
        invalid={invalid}
        aria-describedby={invalid ? `setting-${id}-error` : undefined}
        containerClassName="w-24"
        onKeyDown={(event) => {
          if (event.key === 'Enter') save(event.currentTarget);
          if (event.key !== 'Escape') return;
          event.currentTarget.value = String(value);
          setInvalid(false);
        }}
        onBlur={(event) => save(event.currentTarget)}
      />
      <span className="text-xs text-fg-muted">{t(unit, { count: value })}</span>
    </SettingRow>
  );
}
