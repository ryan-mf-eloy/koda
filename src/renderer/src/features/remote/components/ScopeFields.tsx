import { useTranslation } from 'react-i18next';
import { Checkbox } from '@/design-system/primitives';
import { SCOPES, type DeviceScope } from '../lib/text';

export interface ScopeFieldsProps {
  value: readonly DeviceScope[];
  onChange: (scopes: DeviceScope[]) => void;
}

/** What a device may do. Reading comes with every device, so it cannot be taken away. */
export function ScopeFields({ value, onChange }: ScopeFieldsProps) {
  const { t } = useTranslation('remote');
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-1 text-sm font-medium text-fg">{t('scopes.title')}</legend>
      {SCOPES.map((scope) => (
        <Checkbox
          key={scope}
          label={t(`scopes.${scope}`)}
          description={t(`scopes.${scope}Hint`)}
          checked={value.includes(scope)}
          disabled={scope === 'read'}
          onCheckedChange={(on) =>
            onChange(SCOPES.filter((item) => (item === scope ? on === true : value.includes(item))))
          }
        />
      ))}
    </fieldset>
  );
}
