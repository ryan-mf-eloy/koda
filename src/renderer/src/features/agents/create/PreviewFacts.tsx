import { motion } from 'motion/react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { AgentToolGrant } from '@/domain';
import { BrandIcon, brandLabel } from '@/design-system/brands';
import { Presence, scaleIn, useVariants } from '@/design-system/motion';
import { TickNumber } from './TickNumber';

export interface PreviewFactsProps {
  tools: AgentToolGrant[];
  skills: number;
  knowledge: number;
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex h-8 items-center justify-between gap-3">
      <dt className="text-fg-muted">{label}</dt>
      <dd className="flex min-w-0 items-center gap-1.5 text-fg-secondary">{children}</dd>
    </div>
  );
}

/** The agent's build-up as plain facts: connected tools, skill and knowledge counts. */
export function PreviewFacts({ tools, skills, knowledge }: PreviewFactsProps) {
  const { t } = useTranslation('agents');
  const pop = useVariants(scaleIn);
  const connected = tools.filter((tool) => tool.access !== 'off');
  return (
    <dl className="flex flex-col divide-y divide-line text-xs">
      <Fact label={t('home.tools')}>
        <Presence mode="popLayout">
          {connected.length === 0 ? (
            <motion.span key="none" variants={pop} initial="hidden" animate="visible" exit="exit">
              {t('create.preview.noTools')}
            </motion.span>
          ) : null}
          {connected.map((tool) => (
            <motion.span
              key={tool.integrationId}
              variants={pop}
              initial="hidden"
              animate="visible"
              exit="exit"
              role="img"
              aria-label={brandLabel(tool.integrationId)}
              className="flex text-fg"
            >
              <BrandIcon brand={tool.integrationId} size={14} label={null} />
            </motion.span>
          ))}
        </Presence>
      </Fact>
      <Fact label={t('sections.skills')}>
        <TickNumber value={skills} />
      </Fact>
      <Fact label={t('sections.knowledge')}>
        <TickNumber value={knowledge} />
      </Fact>
    </dl>
  );
}
