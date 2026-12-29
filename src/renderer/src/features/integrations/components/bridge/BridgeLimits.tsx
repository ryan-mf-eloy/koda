import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Field, Input } from '@/design-system/primitives';
import { runCommand } from '@/services/data/hooks';
import type { OutputOf } from '@/services/procedures';

type Settings = OutputOf<'bridge.pairings'>['settings'];

/** The limits of `BRIDGE_LIMITS`: the Core refuses anything else. */
const FIELDS = [
  { name: 'senderHourlyLimit', min: 1, max: 300 },
  { name: 'senderQueueLimit', min: 1, max: 20 },
] as const;

/** How much one person may send (§5.14 rule 6). */
export function BridgeLimits({ settings }: { settings: Settings }) {
  return (
    <div className="grid grid-cols-2 gap-3">
      {FIELDS.map((field) => (
        <LimitField key={field.name} settings={settings} {...field} />
      ))}
    </div>
  );
}

function LimitField(props: {
  settings: Settings;
  name: 'senderHourlyLimit' | 'senderQueueLimit';
  min: number;
  max: number;
}) {
  const { settings, name, min, max } = props;
  const { t } = useTranslation('integrations');
  const id = useId();
  const [invalid, setInvalid] = useState(false);
  const value = settings[name];
  const save = (input: HTMLInputElement) => {
    const next = input.valueAsNumber;
    const wrong = !Number.isInteger(next) || next < min || next > max;
    setInvalid(wrong);
    if (wrong || next === value) return;
    void runCommand('bridge.setSettings', { accountId: settings.accountId, [name]: next }).catch(
      () => {
        input.value = String(value);
      },
    );
  };
  return (
    <Field
      label={t(`bridge.${name}`)}
      error={invalid ? t('bridge.range', { min, max }) : undefined}
      htmlFor={id}
    >
      <Input
        id={id}
        key={value}
        type="number"
        min={min}
        max={max}
        step={1}
        defaultValue={value}
        onKeyDown={(event) => event.key === 'Enter' && save(event.currentTarget)}
        onBlur={(event) => save(event.currentTarget)}
      />
    </Field>
  );
}
