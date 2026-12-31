import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link as RouterLink } from 'react-router';
import { Button, Field, Input, Link, Skeleton, toast } from '@/design-system/primitives';
import { useCommand, useDataLayer, useQuery } from '@/services';
import { translateMessage } from '@/shared/i18n/translate-message';
import { formatAmount, formatCost, parseAmount } from '@/shared/lib/format';
import { useDraft } from '../store/draft-context';

const MICRO = 1_000_000;
/** L09 §5.13: the range of an `agent-day` budget, in USD. */
const RANGE = { min: 0.01, max: 10_000 };

/**
 * The `agent-day` budget of one agent (L09 §5.13). It is no field of the agent, so it is saved by
 * itself and not with the save bar.
 */
export function DayBudget() {
  const { t, i18n } = useTranslation('agents');
  const locale = i18n.language;
  const agentId = useDraft((state) => state.draft.coreId);
  const query = useQuery('guardrails.budgets', { agentId });
  const save = useCommand('guardrails.setBudget');
  const drop = useCommand('guardrails.removeBudget');
  const [typed, setTyped] = useState<string>();
  const local = useDataLayer().target !== 'pwa';

  const rows = (query.data ?? []).filter((row) => row.scope === 'agent-day');
  const own = rows.find((row) => row.agentId === agentId);
  const row = own ?? rows.find((item) => item.agentId === null);
  const money = (micro: number) => formatCost(micro / MICRO, locale);
  const stored = own ? formatAmount(own.limitMicroUsd / MICRO, locale) : '';
  const text = typed ?? stored;
  const amount = parseAmount(text, locale);
  const valid = amount >= RANGE.min && amount <= RANGE.max;
  const pending = save.state === 'pending' || drop.state === 'pending';
  const error = save.error ?? drop.error;

  const submit = async () => {
    if (!valid || pending) return;
    const saved = await save.run({
      scope: 'agent-day',
      agentId,
      limitMicroUsd: Math.round(amount * MICRO),
      enabled: true,
    });
    if (!saved) return;
    setTyped(undefined);
    toast({ tone: 'success', title: t('limits.day.saved') });
  };
  const remove = async () => {
    if (!own || pending || !(await drop.run({ budgetId: own.id }))) return;
    setTyped(undefined);
    toast({ tone: 'success', title: t('limits.day.removed') });
  };

  return (
    <section className="flex flex-col gap-2" aria-label={t('limits.day.title')}>
      <h3 className="text-sm font-medium">{t('limits.day.title')}</h3>
      {query.status === 'loading' ? (
        <Skeleton lines={2} />
      ) : !query.data ? (
        <div role="alert" className="flex items-center gap-3 text-sm text-fg-secondary">
          {t('limits.day.unavailable')}
          <Button size="sm" onClick={query.refetch}>
            {t('common:actions.retry')}
          </Button>
        </div>
      ) : (
        <form
          className="flex flex-col gap-3 rounded-lg border border-line bg-surface px-4 py-3.5"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <p className="text-sm">
            {!row
              ? t('limits.day.none')
              : !row.enabled
                ? t('limits.day.off')
                : t(own ? 'limits.day.own' : 'limits.day.common', {
                    amount: money(row.limitMicroUsd),
                  })}{' '}
            {row && row.spentMicroUsd !== null
              ? t('limits.day.spent', { amount: money(row.spentMicroUsd) })
              : null}
          </p>
          {local ? (
            <>
              <Field
                label={t('limits.day.amount')}
                hint={t('limits.day.saveNow')}
                error={
                  text !== '' && !valid
                    ? t('limits.range', {
                        min: formatCost(RANGE.min, locale),
                        max: formatCost(RANGE.max, locale),
                      })
                    : undefined
                }
              >
                <Input
                  inputMode="decimal"
                  autoComplete="off"
                  value={text}
                  trailing={<span className="text-xs text-fg-muted">USD</span>}
                  containerClassName="w-40"
                  onChange={(event) => setTyped(event.target.value)}
                />
              </Field>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="submit"
                  size="sm"
                  variant="secondary"
                  disabled={!valid || pending || (text === stored && own?.enabled)}
                >
                  {t('limits.day.save')}
                </Button>
                {own ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={pending}
                    onClick={() => void remove()}
                  >
                    {t('limits.day.remove')}
                  </Button>
                ) : null}
              </div>
              {error ? (
                <p role="alert" className="text-sm text-danger">
                  {translateMessage(error.messageRef)}
                </p>
              ) : null}
            </>
          ) : (
            <p className="text-xs text-fg-muted">{t('limits.day.localOnly')}</p>
          )}
          <p className="text-xs text-fg-muted">
            {t('limits.day.more')}{' '}
            <Link asChild>
              <RouterLink to="/settings/safety">{t('limits.day.settings')}</RouterLink>
            </Link>
          </p>
        </form>
      )}
    </section>
  );
}
