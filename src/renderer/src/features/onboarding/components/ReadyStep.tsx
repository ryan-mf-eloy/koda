import { motion } from 'motion/react';
import { useTranslation } from 'react-i18next';
import { Mascot } from '@/design-system/mascots';
import { listItem, stagger, useVariants } from '@/design-system/motion';
import type { StarterAgent } from '@/domain';
import { Extras } from './Extras';
import { useStarterText } from '../lib/use-starter-text';

export interface ReadyStepProps {
  team: StarterAgent[];
}

const container = stagger({ step: 0.07, delay: 0.1 });

/** Step 4: the chosen mascots gather in a row and look at you. */
export function ReadyStep({ team }: ReadyStepProps) {
  const { t } = useTranslation('onboarding');
  const text = useStarterText();
  const parent = useVariants(container);
  const child = useVariants(listItem);
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-8 text-center">
      <motion.ul
        variants={parent}
        initial="hidden"
        animate="visible"
        className="flex flex-wrap items-end justify-center gap-x-4 gap-y-5"
      >
        {team.map((starter) => (
          <motion.li
            key={starter.id}
            variants={child}
            className="flex w-20 flex-col items-center gap-2"
          >
            <Mascot spec={starter.mascot} mood="success" size="xl" />
            <span className="w-full truncate text-xs text-fg-secondary">{text.name(starter)}</span>
          </motion.li>
        ))}
      </motion.ul>
      <div className="flex max-w-sm flex-col gap-2">
        <h1 className="text-2xl font-semibold tracking-tight text-fg">
          {team.length ? t('ready.title') : t('ready.titleAlone')}
        </h1>
        <p className="text-sm text-fg-muted">
          {team.length
            ? t('ready.description', { count: team.length })
            : t('ready.descriptionAlone')}
        </p>
      </div>
      <Extras />
    </div>
  );
}
