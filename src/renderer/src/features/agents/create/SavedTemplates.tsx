import { motion } from 'motion/react';
import { useTranslation } from 'react-i18next';
import type { AgentTemplate } from '@/domain';
import { Mascot } from '@/design-system/mascots';
import { listItem, stagger, useVariants } from '@/design-system/motion';
import { cn } from '@/shared/lib/cn';
import { roleLabel } from '@/shared/lib/role-label';

export interface SavedTemplatesProps {
  templates: AgentTemplate[];
  selectedId: string | null;
  disabled?: boolean;
  onPick: (template: AgentTemplate) => void;
}

const list = stagger({ step: 0.03 });

/** "Your templates": compact rows of the templates the user saved. Hidden when there are none. */
export function SavedTemplates({ templates, selectedId, disabled, onPick }: SavedTemplatesProps) {
  const { t } = useTranslation('agents');
  const parent = useVariants(list);
  const item = useVariants(listItem);
  if (templates.length === 0) return null;
  return (
    <section className="mt-10 flex flex-col gap-3" aria-labelledby="create-saved-templates">
      <h3 id="create-saved-templates" className="text-xs font-medium text-fg-muted">
        {t('create.start.yourTemplates')}
      </h3>
      <motion.ul
        className="grid grid-cols-[repeat(auto-fill,minmax(min(13rem,100%),1fr))] gap-1.5"
        variants={parent}
        initial="hidden"
        animate="visible"
      >
        {templates.map((template) => (
          <motion.li key={template.id} variants={item}>
            <button
              type="button"
              aria-pressed={selectedId === template.id}
              disabled={disabled}
              onClick={() => onPick(template)}
              className={cn(
                'flex w-full items-center gap-2.5 rounded-lg border px-2 py-1.5 text-left',
                'transition-colors duration-(--duration-fast) disabled:opacity-50',
                selectedId === template.id
                  ? 'border-fg-secondary bg-selected'
                  : 'border-line bg-surface hover:border-line-strong hover:bg-hover',
              )}
            >
              <Mascot spec={template.mascot} size="md" animated={false} />
              <span className="flex min-w-0 flex-col">
                <span className="truncate text-sm font-medium">{template.name}</span>
                <span className="truncate text-xs text-fg-muted">{roleLabel(template.role)}</span>
              </span>
            </button>
          </motion.li>
        ))}
      </motion.ul>
    </section>
  );
}
