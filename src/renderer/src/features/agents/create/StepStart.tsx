import { Sparkles } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, Field, Textarea } from '@/design-system/primitives';
import { Shimmer } from '@/design-system/motion';
import { useAgentList } from '../store/use-agents';
import { useTemplates } from '../store/use-templates';
import { useSkillSeeder } from './use-skill-seeder';
import {
  applyTemplate,
  generateFromPrompt,
  type CreationForm,
  type StepErrors,
} from '../lib/creation';
import { SavedTemplates } from './SavedTemplates';
import { StepHeading } from './StepHeading';

export interface StepStartProps {
  form: CreationForm;
  errors: StepErrors;
  onChange: (changes: Partial<CreationForm>) => void;
  onReplace: (form: CreationForm) => void;
  generating: boolean;
  setGenerating: (value: boolean) => void;
  onGenerated: () => void;
  /** A saved template was applied. */
  onApplyTemplate: () => void;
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
  onApplyTemplate,
}: StepStartProps) {
  const { t } = useTranslation('agents');
  const agents = useAgentList();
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

      {templates.status === 'ready' ? (
        <SavedTemplates
          templates={templates.data}
          selectedId={form.templateId}
          disabled={generating}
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
    </div>
  );
}
