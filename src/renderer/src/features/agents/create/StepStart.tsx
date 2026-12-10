import { Brain, Check, IdCard, Plus, Wrench } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { randomMascot } from '@/design-system/mascots';
import { cn } from '@/shared/lib/cn';
import { useAgentList } from '../store/use-agents';
import { useTemplates } from '../store/use-templates';
import { useSkillSeeder } from './use-skill-seeder';
import { applyTemplate, emptyForm, type CreationForm } from '../lib/creation';
import { SavedTemplates } from './SavedTemplates';
import { StepHeading } from './StepHeading';

export interface StepStartProps {
  form: CreationForm;
  onReplace: (form: CreationForm) => void;
  /** A saved template was applied. */
  onApplyTemplate: () => void;
}

const outline = [
  { id: 'identity', icon: IdCard },
  { id: 'brain', icon: Brain },
  { id: 'abilities', icon: Wrench },
] as const;

/** Where the new agent starts: a blank agent built step by step, or one of the user's templates. */
export function StepStart({ form, onReplace, onApplyTemplate }: StepStartProps) {
  const { t } = useTranslation('agents');
  const agents = useAgentList();
  const templates = useTemplates();
  const seed = useSkillSeeder();
  const blank = form.templateId === null;

  return (
    <div>
      <StepHeading title={t('create.start.title')} description={t('create.start.description')} />
      <button
        type="button"
        aria-pressed={blank}
        onClick={() => {
          if (!blank) onReplace(emptyForm(randomMascot(`new-${Date.now()}`)));
        }}
        className={cn(
          'relative flex w-full flex-col gap-4 rounded-xl border p-4 text-left outline-none',
          'transition-colors duration-(--duration-fast) focus-visible:outline-2 focus-visible:outline-ring',
          blank
            ? 'border-fg-secondary bg-selected'
            : 'border-line bg-surface hover:border-line-strong hover:bg-hover',
        )}
      >
        <span className="flex items-start gap-3 pr-6">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-lg border border-line bg-inset text-fg-secondary">
            <Plus aria-hidden strokeWidth={1.75} className="size-5" />
          </span>
          <span className="flex min-w-0 flex-col gap-0.5">
            <span className="text-base font-medium">{t('create.start.blank')}</span>
            <span className="text-sm text-fg-muted">{t('create.start.blankHint')}</span>
          </span>
        </span>
        <span className="flex flex-wrap gap-1.5">
          {outline.map(({ id, icon: Icon }) => (
            <span
              key={id}
              className="inline-flex h-control-sm items-center gap-1.5 rounded-full border border-line bg-surface px-2.5 text-xs text-fg-secondary"
            >
              <Icon aria-hidden strokeWidth={1.75} className="size-3.5" />
              {t(`create.start.outline.${id}`)}
            </span>
          ))}
        </span>
        {blank ? (
          <span className="absolute top-4 right-4 flex size-5 items-center justify-center rounded-full bg-accent text-accent-fg">
            <Check aria-hidden strokeWidth={2.5} className="size-3" />
          </span>
        ) : null}
      </button>

      {templates.status === 'ready' && templates.data.length > 0 ? (
        <SavedTemplates
          templates={templates.data}
          selectedId={form.templateId}
          onPick={(template) => {
            onReplace(
              applyTemplate(
                form,
                template,
                seed,
                (agents.data ?? []).map((agent) => agent.name),
              ),
            );
            onApplyTemplate();
          }}
        />
      ) : null}
      {templates.status === 'ready' && templates.data.length === 0 ? (
        <p className="mt-8 rounded-lg border border-dashed border-line px-4 py-3 text-sm text-fg-muted">
          {t('create.start.noTemplates')}{' '}
          <Link
            to="/agents?tab=templates"
            className="text-fg underline decoration-line-strong underline-offset-2 hover:decoration-fg"
          >
            {t('create.start.browseTemplates')}
          </Link>
        </p>
      ) : null}
    </div>
  );
}
