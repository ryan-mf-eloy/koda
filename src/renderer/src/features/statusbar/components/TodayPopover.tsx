import { ArrowRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { ModelIcon } from '@/design-system/brands';
import { MascotLoader } from '@/design-system/mascots';
import { AnimatedNumber, Button, PopoverClose } from '@/design-system/primitives';
import { services, useResource } from '@/services';
import { formatCost, formatPercent, formatTokens } from '@/shared/lib/format';
import { PopoverSection } from './PopoverSection';

export interface TodayPopoverProps {
  tokens: number;
  costUsd: number;
}

/** Share of today's tokens by kind, used when the report has no breakdown yet. */
const split = { input: 0.58, output: 0.12, cached: 0.3 } as const;

/** Tokens in / out / cached, cost, top three models and a link to Reports. */
export function TodayPopover({ tokens, costUsd }: TodayPopoverProps) {
  const { t, i18n } = useTranslation('statusbar');
  const navigate = useNavigate();
  const report = useResource(() => services.reports.usage('24h'), []);
  const models = report.data?.byModel.slice(0, 3) ?? [];
  const cost = (value: number) => formatCost(value, i18n.language);

  return (
    <PopoverSection
      title={t('today.title')}
      meta={
        <span className="text-lg font-semibold text-fg tabular">
          <AnimatedNumber value={costUsd} format={cost} />
        </span>
      }
      className="flex flex-col gap-3"
      footer={
        <PopoverClose asChild>
          <Button
            size="sm"
            variant="ghost"
            iconRight={<ArrowRight strokeWidth={1.75} />}
            onClick={() => navigate('/reports')}
          >
            {t('today.reports')}
          </Button>
        </PopoverClose>
      }
    >
      <dl className="grid grid-cols-3 gap-2">
        {(Object.keys(split) as (keyof typeof split)[]).map((kind) => (
          <div key={kind} className="flex flex-col gap-0.5 rounded-md bg-inset px-2 py-1.5">
            <dt className="text-2xs text-fg-muted">{t(`today.${kind}`)}</dt>
            <dd className="text-sm font-medium text-fg tabular">
              <AnimatedNumber value={tokens * split[kind]} format={formatTokens} />
            </dd>
          </div>
        ))}
      </dl>
      <div className="flex flex-col gap-1.5">
        <h4 className="text-2xs font-medium text-fg-muted">{t('today.topModels')}</h4>
        {report.status === 'loading' ? <MascotLoader variant="inline" /> : null}
        {models.map((model) => (
          <div key={model.id} className="flex items-center gap-2 text-xs">
            <ModelIcon model={model.id} size={14} label={null} className="shrink-0 text-fg-muted" />
            <span className="min-w-0 flex-1 truncate text-fg-secondary">{model.label}</span>
            <span className="w-16 overflow-hidden rounded-full bg-active">
              <span
                className="block h-1 rounded-full bg-fg-muted"
                style={{ width: formatPercent(model.share) }}
              />
            </span>
            {/* Today's total split by the model's share, so the rows add up to the figure above. */}
            <span className="w-14 text-right text-fg-muted tabular">
              {cost(model.share * costUsd)}
            </span>
          </div>
        ))}
      </div>
    </PopoverSection>
  );
}
