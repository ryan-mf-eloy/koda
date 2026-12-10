import { motion } from 'motion/react';
import { useTranslation } from 'react-i18next';
import { fadeUp, useVariants } from '@/design-system/motion';
import type { SettingsSectionId } from '../lib/settings-index';
import { sectionViews } from './section-views';

export interface SettingsSectionViewProps {
  section: SettingsSectionId;
  /** Smaller heading, used in search results. */
  compact?: boolean;
}

/** A section's title, description and groups. */
export function SettingsSectionView({ section, compact = false }: SettingsSectionViewProps) {
  const { t } = useTranslation('settings');
  const variants = useVariants(fadeUp);
  const View = sectionViews[section];

  return (
    <motion.section
      key={section}
      variants={variants}
      initial="hidden"
      animate="visible"
      className="flex flex-col gap-6"
      aria-label={t(`sections.${section}`)}
    >
      <header className="flex flex-col gap-1">
        <h2
          className={
            compact ? 'text-sm font-medium text-fg' : 'text-xl font-semibold tracking-tight text-fg'
          }
        >
          {t(`sections.${section}`)}
        </h2>
        {compact ? null : (
          <p className="text-sm text-fg-muted">{t(`sectionDescriptions.${section}`)}</p>
        )}
      </header>
      <View />
    </motion.section>
  );
}
