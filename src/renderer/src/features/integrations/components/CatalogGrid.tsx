import { AnimatePresence, motion } from 'motion/react';
import type { Agent, Integration } from '@/domain';
import { listItem, useVariants } from '@/design-system/motion';
import { IntegrationCard } from './IntegrationCard';

export interface CatalogGridProps {
  integrations: Integration[];
  agents: Agent[];
}

/** Auto-filling grid of catalog cards (min 260px). Cards fade in and reflow as filters change. */
export function CatalogGrid({ integrations, agents }: CatalogGridProps) {
  const variants = useVariants(listItem);
  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(min(260px,100%),1fr))] gap-3">
      <AnimatePresence initial={false} mode="popLayout">
        {integrations.map((integration) => (
          <motion.div
            key={integration.id}
            layout="position"
            variants={variants}
            initial="hidden"
            animate="visible"
            exit="exit"
          >
            <IntegrationCard integration={integration} agents={agents} />
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}
