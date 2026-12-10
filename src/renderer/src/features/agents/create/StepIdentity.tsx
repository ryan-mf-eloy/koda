import { useTranslation } from 'react-i18next';
import { Shuffle } from 'lucide-react';
import { Button, Field, Input, Textarea } from '@/design-system/primitives';
import { MascotPicker, randomMascot } from '@/design-system/mascots';
import { NAME_MAX, type CreationForm, type StepErrors } from '../lib/creation';
import { StepHeading } from './StepHeading';

export interface StepIdentityProps {
  form: CreationForm;
  errors: StepErrors;
  onChange: (changes: Partial<CreationForm>) => void;
}

export function StepIdentity({ form, errors, onChange }: StepIdentityProps) {
  const { t } = useTranslation('agents');
  const error = (key: keyof CreationForm) =>
    errors[key] ? t(`create.errors.${errors[key]}`) : undefined;
  return (
    <div>
      <StepHeading
        title={t('create.identity.title')}
        description={t('create.identity.description')}
      />
      <div className="flex flex-col gap-5">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label={t('identity.name')} error={error('name')}>
            <Input
              value={form.name}
              maxLength={NAME_MAX + 8}
              placeholder={t('identity.namePlaceholder')}
              onChange={(event) => onChange({ name: event.target.value })}
            />
          </Field>
          <Field label={t('identity.role')} error={error('role')}>
            <Input
              value={form.role}
              placeholder={t('identity.rolePlaceholder')}
              onChange={(event) => onChange({ role: event.target.value })}
            />
          </Field>
        </div>
        <Field label={t('identity.description')} optional optionalLabel={t('common:optional')}>
          <Textarea
            autoGrow
            minRows={2}
            value={form.description}
            placeholder={t('identity.descriptionPlaceholder')}
            onChange={(event) => onChange({ description: event.target.value })}
          />
        </Field>
        <div className="flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-fg-secondary">{t('identity.look')}</span>
            <Button
              size="sm"
              variant="ghost"
              icon={<Shuffle strokeWidth={1.75} />}
              onClick={() => onChange({ mascot: randomMascot(`new-${Date.now().toString(36)}`) })}
            >
              {t('identity.shuffle')}
            </Button>
          </div>
          <MascotPicker
            className="rounded-xl border border-line bg-surface p-4 [&>div:first-child]:hidden"
            value={form.mascot}
            onChange={(mascot) => onChange({ mascot })}
            labels={{
              shape: t('identity.shape'),
              color: t('identity.color'),
              eyes: t('identity.eyes'),
              shuffle: t('identity.shuffle'),
            }}
          />
        </div>
      </div>
    </div>
  );
}
