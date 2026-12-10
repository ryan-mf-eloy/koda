import { Sparkles } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, Field, Skeleton, Textarea } from '@/design-system/primitives';
import { Mascot } from '@/design-system/mascots';
import { Shimmer } from '@/design-system/motion';
import { useTemplates } from '../store/use-templates';
import { useSkillSeeder } from './use-skill-seeder';
import { cn } from '@/shared/lib/cn';
import {
  applyTemplate,
  generateFromPrompt,
  type CreationForm,
  type StepErrors,
} from '../lib/creation';
import { StepHeading } from './StepHeading';

export interface StepStartProps {
  form: CreationForm;
  errors: StepErrors;
  onChange: (changes: Partial<CreationForm>) => void;
  onReplace: (form: CreationForm) => void;
  generating: boolean;
  setGenerating: (value: boolean) => void;
  onGenerated: () => void;
}

const examples = ['reviewer', 'research', 'inbox', 'standup'] as const;
const GENERATE_MS = 1500;

export function StepStart({
  form,
  errors,
  onChange,
  onReplace,
  generating,
  setGenerating,
  onGenerated,
}: StepStartProps) {
  const { t } = useTranslation('agents');
  const templates = useTemplates();
  const seed = useSkillSeeder();
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const generate = () => {
    if (form.prompt.trim().length < 12) return;
    setGenerating(true);
    timer.current = window.setTimeout(() => {
      onReplace(generateFromPrompt({ ...form, templateId: null }, seed));
      setGenerating(false);
      onGenerated();
    }, GENERATE_MS);
  };

  return (
    <div>
      <StepHeading title={t('create.start.title')} description={t('create.start.description')} />
      <Field
        label={t('create.start.promptLabel')}
        error={errors.prompt ? t(`create.errors.${errors.prompt}`) : undefined}
      >
        <Textarea
          autoGrow
          minRows={5}
          maxRows={12}
          value={form.prompt}
          disabled={generating}
          placeholder={t('create.start.placeholder')}
          onChange={(event) => onChange({ prompt: event.target.value, templateId: null })}
          className="text-base"
        />
      </Field>
      <div className="mt-3 flex flex-wrap items-center gap-1.5">
        <span className="mr-1 text-xs text-fg-muted">{t('create.start.try')}</span>
        {examples.map((id) => (
          <button
            key={id}
            type="button"
            disabled={generating}
            onClick={() =>
              onChange({ prompt: t(`create.start.examples.${id}.prompt`), templateId: null })
            }
            className="h-control-sm rounded-full border border-line px-2.5 text-xs text-fg-secondary transition-colors hover:border-line-strong hover:bg-hover"
          >
            {t(`create.start.examples.${id}.label`)}
          </button>
        ))}
      </div>
      <div className="mt-5 flex items-center gap-3">
        <Button
          variant="secondary"
          icon={<Sparkles strokeWidth={1.75} className="text-ai" />}
          onClick={generate}
          loading={generating}
          disabled={form.prompt.trim().length < 12}
        >
          {t('create.start.generate')}
        </Button>
        {generating ? (
          <Shimmer className="text-sm">{t('create.start.generating')}</Shimmer>
        ) : (
          <span className="text-xs text-fg-muted">{t('create.start.generateHint')}</span>
        )}
      </div>

      <div className="mt-10 flex items-center gap-3 text-xs text-fg-muted">
        <span className="h-px flex-1 bg-line" />
        {t('create.start.orTemplate')}
        <span className="h-px flex-1 bg-line" />
      </div>
      <div className="mt-4 grid grid-cols-[repeat(auto-fill,minmax(min(9rem,100%),1fr))] gap-2">
        {templates.status !== 'ready'
          ? Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-16 rounded-lg" />)
          : templates.data.map((template) => (
              <button
                key={template.id}
                type="button"
                aria-pressed={form.templateId === template.id}
                disabled={generating}
                onClick={() => onReplace(applyTemplate(form, template, seed))}
                className={cn(
                  'flex items-center gap-2.5 rounded-lg border p-2.5 text-left transition-colors duration-(--duration-fast)',
                  form.templateId === template.id
                    ? 'border-fg-secondary bg-selected'
                    : 'border-line bg-surface hover:border-line-strong',
                )}
              >
                <Mascot spec={template.mascot} size="md" animated={false} />
                <span className="flex min-w-0 flex-col">
                  <span className="truncate text-sm font-medium">{template.name}</span>
                  <span className="truncate text-xs text-fg-muted">{template.role}</span>
                </span>
              </button>
            ))}
      </div>
    </div>
  );
}
