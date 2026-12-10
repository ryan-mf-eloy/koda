import { Plus } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import type { AgentTemplate } from '@/domain';
import { Button } from '@/design-system/primitives';
import { Mascot, mascotPalette } from '@/design-system/mascots';

export interface TemplateCardProps {
  template: AgentTemplate;
}

/** Template: big mascot, name + role, one sentence, skills as one line of meta, "Add". */
export function TemplateCard({ template }: TemplateCardProps) {
  const { t } = useTranslation('agents');
  const palette = mascotPalette(template.mascot.hue);
  return (
    <article className="group flex h-full gap-4 rounded-xl border border-line bg-surface p-4 transition-colors duration-(--duration-fast) hover:border-line-strong">
      <div
        className="flex size-20 shrink-0 items-center justify-center rounded-2xl"
        style={{
          background: `radial-gradient(circle at 50% 50%, ${palette.soft}, transparent 72%)`,
        }}
      >
        <Mascot spec={template.mascot} size="xl" animated={false} />
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-1 py-0.5">
        <div className="flex min-w-0 items-start gap-2">
          <h3 className="flex min-w-0 flex-1 items-baseline gap-2">
            <span className="truncate text-base font-medium">{template.name}</span>
            <span className="truncate text-sm font-normal text-fg-muted">{template.role}</span>
          </h3>
          <Button
            asChild
            size="sm"
            variant="secondary"
            icon={<Plus strokeWidth={1.75} />}
            aria-label={t('templates.addNamed', { name: template.name })}
            className="-mt-1 shrink-0"
          >
            <Link to={`/agents/new?template=${template.id}`}>{t('common:actions.add')}</Link>
          </Button>
        </div>
        <p className="line-clamp-2 text-sm text-fg-secondary">{template.description}</p>
        <p className="mt-auto truncate pt-1 text-xs text-fg-muted">
          {template.skills.length > 0
            ? t('templates.skills', {
                count: template.skills.length,
                list: template.skills.join(', '),
              })
            : t('templates.noSkills')}
        </p>
      </div>
    </article>
  );
}
