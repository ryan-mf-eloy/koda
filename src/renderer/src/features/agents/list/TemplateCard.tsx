import { Plus } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import type { AgentTemplate } from '@/domain';
import { Button } from '@/design-system/primitives';
import { Mascot, mascotPalette } from '@/design-system/mascots';

export interface TemplateCardProps {
  template: AgentTemplate;
}

export function TemplateCard({ template }: TemplateCardProps) {
  const { t } = useTranslation('agents');
  const palette = mascotPalette(template.mascot.hue);
  return (
    <article className="group flex flex-col gap-3 rounded-xl border border-line bg-surface p-4 transition-colors duration-(--duration-fast) hover:border-line-strong">
      <div className="flex items-start gap-3">
        <div
          className="flex size-14 shrink-0 items-center justify-center rounded-xl"
          style={{
            background: `radial-gradient(circle at 50% 45%, ${palette.soft}, transparent 72%)`,
          }}
        >
          <Mascot spec={template.mascot} size="lg" />
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <h3 className="truncate text-sm font-medium">{template.name}</h3>
          <span className="truncate text-xs text-fg-muted">{template.role}</span>
        </div>
        <Button
          asChild
          size="sm"
          variant="secondary"
          icon={<Plus strokeWidth={1.75} />}
          aria-label={t('templates.addNamed', { name: template.name })}
        >
          <Link to={`/agents/new?template=${template.id}`}>{t('common:actions.add')}</Link>
        </Button>
      </div>
      <p className="line-clamp-2 text-sm text-fg-muted">{template.description}</p>
      {template.skills.length > 0 ? (
        <ul className="mt-auto flex flex-wrap gap-1">
          {template.skills.map((skill) => (
            <li
              key={skill}
              className="rounded-sm border border-line bg-inset px-1.5 py-px font-mono text-2xs text-fg-secondary"
            >
              {skill}
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-auto text-xs text-fg-faint">{t('templates.noSkills')}</p>
      )}
    </article>
  );
}
