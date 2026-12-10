import { motion } from 'motion/react';
import { useTranslation } from 'react-i18next';
import { MascotLoader } from '@/design-system/mascots';
import { Shimmer, fadeUp, useVariants } from '@/design-system/motion';
import type { Agent } from '@/domain';

export interface ThinkingRowProps {
  agent: Agent;
}

/**
 * Before the first token: the agent's own mascot reading along in the avatar gutter (the typing
 * loader), its name, and a shimmering "Thinking…".
 */
export function ThinkingRow({ agent }: ThinkingRowProps) {
  const { t } = useTranslation('chat');
  const variants = useVariants(fadeUp);
  return (
    <motion.div variants={variants} initial="hidden" animate="visible" className="flex pt-2">
      <div className="flex w-14 shrink-0" aria-hidden>
        <MascotLoader variant="typing" spec={agent.mascot} size="lg" className="-mt-0.5" />
      </div>
      <div className="flex min-w-0 flex-col gap-1.5" aria-hidden>
        <span className="text-sm font-medium text-fg">{agent.name}</span>
        <Shimmer className="text-base">{t('transcript.thinking')}</Shimmer>
      </div>
      <span className="sr-only" role="status">
        {t('transcript.isThinking', { name: agent.name })}
      </span>
    </motion.div>
  );
}
