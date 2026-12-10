import { useTranslation } from 'react-i18next';
import { AgentAvatar } from '@/design-system/mascots';
import { Shimmer, fadeUp, useVariants } from '@/design-system/motion';
import { motion } from 'motion/react';
import type { Agent } from '@/domain';
import { useHueText } from '../model';

export interface ThinkingRowProps {
  agent: Agent;
}

/** Before the first token: the agent's thinking mascot and a shimmering label. */
export function ThinkingRow({ agent }: ThinkingRowProps) {
  const { t } = useTranslation('chat');
  const color = useHueText(agent.mascot.hue);
  const variants = useVariants(fadeUp);
  return (
    <motion.div
      variants={variants}
      initial="hidden"
      animate="visible"
      className="flex gap-3"
      aria-live="polite"
    >
      <AgentAvatar agent={{ ...agent, mood: 'thinking' }} size="md" showStatus={false} />
      <div className="flex min-w-0 flex-col">
        <span className="text-sm font-medium" style={{ color }}>
          {agent.name}
        </span>
        <Shimmer className="text-base">{t('transcript.thinking')}</Shimmer>
      </div>
    </motion.div>
  );
}
