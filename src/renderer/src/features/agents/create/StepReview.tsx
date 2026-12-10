import { Pencil } from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { BrandIcon, brandLabel } from '@/design-system/brands';
import { Badge, Button, KeyValue } from '@/design-system/primitives';
import { services, useResource } from '@/services';
import { formatTokens } from '@/shared/lib/format';
import type { CreationForm, CreationStep, StepErrors } from '../lib/creation';
import { estimateTokens } from '../lib/tokens';
import { StepHeading } from './StepHeading';

export interface StepReviewProps {
  form: CreationForm;
  errors: StepErrors;
  onEditStep: (step: CreationStep) => void;
}

function Block({
  title,
  step,
  onEdit,
  children,
}: {
  title: string;
  step: CreationStep;
  onEdit: (step: CreationStep) => void;
  children: ReactNode;
}) {
  const { t } = useTranslation('agents');
  return (
    <section className="rounded-lg border border-line bg-surface">
      <header className="flex h-10 items-center justify-between border-b border-line pr-1.5 pl-3">
        <h3 className="text-sm font-medium">{title}</h3>
        <Button
          size="sm"
          variant="ghost"
          icon={<Pencil strokeWidth={1.75} />}
          onClick={() => onEdit(step)}
        >
          {t('common:actions.edit')}
        </Button>
      </header>
      <div className="p-3">{children}</div>
    </section>
  );
}

export function StepReview({ form, errors, onEditStep }: StepReviewProps) {
  const { t, i18n } = useTranslation('agents');
  const models = useResource(() => services.providers.models(), []);
  const model = models.data?.find((item) => item.id === form.modelId);
  const tools = form.tools.filter((tool) => tool.access !== 'off');
  const skills = form.skills.filter((skill) => skill.enabled);
  const problems = Object.values(errors);

  return (
    <div>
      <StepHeading title={t('create.review.title')} description={t('create.review.description')} />
      {problems.length > 0 ? (
        <p className="mb-4 rounded-lg border border-danger-line bg-danger-soft px-3 py-2 text-sm text-danger">
          {t('create.review.fix')}
        </p>
      ) : null}
      <div className="flex flex-col gap-3">
        <Block title={t('create.steps.identity')} step="identity" onEdit={onEditStep}>
          <KeyValue
            items={[
              { label: t('identity.name'), value: form.name || '—' },
              { label: t('identity.role'), value: form.role || '—' },
              { label: t('identity.description'), value: form.description || '—' },
            ]}
          />
        </Block>
        <Block title={t('create.steps.brain')} step="brain" onEdit={onEditStep}>
          <KeyValue
            items={[
              { label: t('model.model'), value: model?.name ?? form.modelId },
              { label: t('model.effort'), value: t(`model.efforts.${form.effort}.label`) },
              {
                label: t('instructions.title'),
                value: t('instructions.tokens', {
                  value: formatTokens(estimateTokens(form.instructions), i18n.language),
                }),
              },
            ]}
          />
        </Block>
        <Block title={t('create.steps.abilities')} step="abilities" onEdit={onEditStep}>
          <div className="flex flex-col gap-3 text-sm">
            <div className="flex flex-wrap items-center gap-1.5">
              {tools.length === 0 ? (
                <span className="text-fg-muted">{t('create.review.noTools')}</span>
              ) : null}
              {tools.map((tool) => (
                <Badge key={tool.integrationId} size="md">
                  <BrandIcon brand={tool.integrationId} size={12} label={null} />
                  {brandLabel(tool.integrationId)}
                  <span className="text-fg-muted">· {t(`tools.access.${tool.access}`)}</span>
                </Badge>
              ))}
            </div>
            <div className="flex flex-wrap gap-1">
              {skills.map((skill) => (
                <span
                  key={skill.id}
                  className="rounded-sm border border-line bg-inset px-1.5 py-px font-mono text-2xs text-fg-secondary"
                >
                  {skill.name}
                </span>
              ))}
              {skills.length === 0 ? (
                <span className="text-fg-muted">{t('create.review.noSkills')}</span>
              ) : null}
            </div>
            <span className="text-xs text-fg-muted">
              {t('create.review.knowledge', { count: form.files.length + form.links.length })}
            </span>
          </div>
        </Block>
      </div>
    </div>
  );
}
