import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { Field, SegmentedControl, Select } from '@/design-system/primitives';
import {
  activeDays,
  formatClock,
  schedulePresets,
  timeSlots,
  timezones,
  type SchedulePreset,
  type ScheduleSpec,
} from '../lib/schedule';
import { DayChips } from './DayChips';
import { ScheduleSentence } from './ScheduleSentence';

export interface ScheduleFieldsProps {
  value: ScheduleSpec;
  onChange: (spec: ScheduleSpec) => void;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** Preset, time, days and time zone, with the sentence echo underneath. */
export function ScheduleFields({ value, onChange }: ScheduleFieldsProps) {
  const { t, i18n } = useTranslation('automations');
  const id = useId();
  const set = (patch: Partial<ScheduleSpec>) => onChange({ ...value, ...patch });

  const setPreset = (preset: SchedulePreset) => {
    if (preset === 'weekly') set({ preset, days: [value.days[0] ?? 1] });
    else if (preset === 'custom') set({ preset, days: activeDays(value) });
    else set({ preset });
  };

  const hourly = value.preset === 'hourly';
  const editableDays = value.preset === 'weekly' || value.preset === 'custom';

  return (
    <>
      <SegmentedControl<SchedulePreset>
        aria-label={t('form.preset')}
        value={value.preset}
        onValueChange={setPreset}
        options={schedulePresets.map((preset) => ({
          value: preset,
          label: t(`presets.${preset}`),
        }))}
        className="self-start"
      />
      <div className="grid grid-cols-[minmax(0,140px)_minmax(0,1fr)] gap-3">
        {hourly ? (
          <Field label={t('form.minute')} htmlFor={`${id}-minute`}>
            <Select
              id={`${id}-minute`}
              value={String(value.minute)}
              onValueChange={(minute) => set({ minute: Number(minute) })}
              options={[0, 5, 10, 15, 20, 30, 45].map((minute) => ({
                value: String(minute),
                label: `:${pad(minute)}`,
              }))}
            />
          </Field>
        ) : (
          <Field label={t('form.time')} htmlFor={`${id}-time`}>
            <Select
              id={`${id}-time`}
              value={String(value.hour * 60 + value.minute)}
              onValueChange={(minutes) =>
                set({ hour: Math.floor(Number(minutes) / 60), minute: Number(minutes) % 60 })
              }
              options={timeSlots(value.hour * 60 + value.minute).map((minutes) => ({
                value: String(minutes),
                label: formatClock(Math.floor(minutes / 60), minutes % 60, i18n.language),
              }))}
            />
          </Field>
        )}
        <Field label={t('form.timezone')} htmlFor={`${id}-zone`}>
          <Select
            id={`${id}-zone`}
            value={value.timezone}
            onValueChange={(timezone) => set({ timezone })}
            options={timezones.map((zone) => ({
              value: zone.id,
              label: zone.city,
              description: zone.id,
            }))}
          />
        </Field>
      </div>
      {hourly ? null : (
        <Field label={t('form.days')} htmlFor={`${id}-days`}>
          <DayChips
            id={`${id}-days`}
            value={activeDays(value)}
            single={value.preset === 'weekly'}
            disabled={!editableDays}
            onChange={(days) => set({ days })}
          />
        </Field>
      )}
      <ScheduleSentence spec={value} />
    </>
  );
}
