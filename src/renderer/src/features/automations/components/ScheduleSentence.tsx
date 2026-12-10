import { CalendarClock } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useTranslation } from 'react-i18next';
import { fade, useVariants } from '@/design-system/motion';
import { describeSchedule, type ScheduleSpec } from '../lib/schedule';

export interface ScheduleSentenceProps {
  spec: ScheduleSpec;
}

/** Live echo of the schedule in plain words. */
export function ScheduleSentence({ spec }: ScheduleSentenceProps) {
  const { t, i18n } = useTranslation('automations');
  const variants = useVariants(fade);
  const sentence = describeSchedule(spec, t, i18n.language);
  return (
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
  );
}
