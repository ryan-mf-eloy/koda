import { CalendarClock } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useTranslation } from 'react-i18next';
import { fade, useVariants } from '@/design-system/motion';
import { useQuery } from '@/services';
import { describeSchedule, toCron, type ScheduleSpec } from '../lib/schedule';

export interface ScheduleSentenceProps {
  spec: ScheduleSpec;
}

/** Live echo of the schedule in plain words, and the next times as the Core reads it (§3.1). */
export function ScheduleSentence({ spec }: ScheduleSentenceProps) {
  const { t, i18n } = useTranslation('automations');
  const variants = useVariants(fade);
  const sentence = describeSchedule(spec, t, i18n.language);
  const { data } = useQuery('automations.previewSchedule', {
    cron: toCron(spec),
    tz: spec.timezone,
    count: 3,
  });
  const when = new Intl.DateTimeFormat(i18n.language, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: spec.timezone,
  });
  const noDays = spec.preset === 'custom' && spec.days.length === 0;
  return (
    <div className="flex flex-col gap-1.5">
      <p
        aria-live="polite"
        className="flex min-h-9 items-center gap-2 rounded-md bg-inset px-3 text-sm text-fg-secondary"
      >
        <CalendarClock strokeWidth={1.75} className="size-4 shrink-0 text-fg-muted" aria-hidden />
        <AnimatePresence mode="wait" initial={false}>
          <motion.span
            key={sentence}
            variants={variants}
            initial="hidden"
            animate="visible"
            exit="exit"
          >
            {sentence}
          </motion.span>
        </AnimatePresence>
      </p>
      {!data || noDays ? null : (
        <p aria-live="polite" className="px-3 text-xs text-fg-muted">
          {!data.valid
            ? t('form.cronInvalid')
            : data.next.length === 0
              ? t('form.cronNever')
              : t('form.nextTimes', {
                  times: data.next.map((at) => when.format(new Date(at))).join(' · '),
                })}
        </p>
      )}
    </div>
  );
}
