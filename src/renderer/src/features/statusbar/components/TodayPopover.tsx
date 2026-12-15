import { ArrowRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { ModelIcon } from '@/design-system/brands';
import { MascotLoader } from '@/design-system/mascots';
import { AnimatedNumber, Button, PopoverClose } from '@/design-system/primitives';
import { useQuery } from '@/services';
import { formatCost, formatPercent, formatTokens } from '@/shared/lib/format';
import { todayMark } from '../lib/counts';
import { PopoverSection } from './PopoverSection';

const MICRO = 1_000_000;

/**
 * Tokens in / out / cached, money, top three models and a link to Reports, all from
 * `usage.today` (L21 §5.9.9, L22 §9): billed money apart from the subscription work at API prices,
 * "partial" while some request has no price, and "—" for what is unknown.
 */
export function TodayPopover() {
  const { t, i18n } = useTranslation('statusbar');
  const navigate = useNavigate();
  const today = useQuery('usage.today', {});
  const data = today.data;
  const cost = (micro: number | null) =>
    micro === null ? '—' : formatCost(micro / MICRO, i18n.language);

  return (
    <PopoverSection
      title={t('today.title')}
      meta={
        <span className="text-lg font-semibold text-fg tabular">
          {data?.billedMicro == null ? (
            '—'
          ) : (
            <AnimatedNumber
              value={data.billedMicro / MICRO}
              format={(v) => `${todayMark(data)}${formatCost(v, i18n.language)}`}
            />
          )}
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
      {today.status === 'loading' ? <MascotLoader variant="inline" /> : null}
      {data ? (
        <>
          <dl className="grid grid-cols-3 gap-2">
            {(
              [
                ['input', data.inputTokens],
                ['output', data.outputTokens],
                ['cached', data.cachedTokens],
              ] as const
            ).map(([kind, value]) => (
              <div key={kind} className="flex flex-col gap-0.5 rounded-md bg-inset px-2 py-1.5">
                <dt className="text-2xs text-fg-muted">{t(`today.${kind}`)}</dt>
                <dd className="text-sm font-medium text-fg tabular">
                  <AnimatedNumber value={value} format={formatTokens} />
                </dd>
              </div>
            ))}
          </dl>
          {data.equivalentMicro ? (
            <p className="text-xs text-fg-muted tabular">
              {t('today.equivalent', { cost: cost(data.equivalentMicro) })}
            </p>
          ) : null}
          {data.estimatedRequests > 0 ? (
            <p className="text-xs text-fg-muted">
              {t('today.estimated', { count: data.estimatedRequests })}
            </p>
          ) : null}
          {data.unpricedRequests > 0 ? (
            <p className="text-xs text-fg-muted">
              {t('today.partial', { count: data.unpricedRequests })}
            </p>
          ) : null}
          {data.cliTurns > 0 ? (
            <p className="text-xs text-fg-muted">{t('today.cliTurns', { count: data.cliTurns })}</p>
          ) : null}
          <div className="flex flex-col gap-1.5">
            <h4 className="text-2xs font-medium text-fg-muted">{t('today.topModels')}</h4>
            {data.topModels.length === 0 ? (
              <p className="text-xs text-fg-muted">{t('today.noModels')}</p>
            ) : null}
            {data.topModels.map((model) => (
              <div key={model.modelId} className="flex items-center gap-2 text-xs">
                <ModelIcon
                  model={model.modelId}
                  size={14}
                  label={null}
                  color
                  className="shrink-0"
                />
                <span className="min-w-0 flex-1 truncate text-fg-secondary">{model.label}</span>
                <span className="w-16 overflow-hidden rounded-full bg-active">
                  <span
                    className="block h-1 rounded-full bg-fg-muted"
                    style={{ width: formatPercent(model.share) }}
                  />
                </span>
                <span className="w-14 text-right text-fg-muted tabular">
                  {formatTokens(model.tokens)}
                </span>
              </div>
            ))}
          </div>
        </>
      ) : null}
    </PopoverSection>
  );
}
