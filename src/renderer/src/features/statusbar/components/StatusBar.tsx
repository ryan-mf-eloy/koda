import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useStatusModel } from '../hooks/use-status-model';
import { useStatusPlan } from '../hooks/use-status-plan';
import { usageLevels } from '../lib/overflow';
import { centerEntries, rightEntries } from './status-items';
import { UsageChip } from './UsageChip';
import { UsageOverflow } from './UsageOverflow';

/**
 * The 28px strip at the bottom of the window. A hidden copy of every item is measured so the bar
 * can drop detail and hide items (see `planStatusBar`) instead of wrapping or overlapping.
 */
export function StatusBar() {
  const { t } = useTranslation('statusbar');
  const model = useStatusModel();
  const providerIds = useMemo(() => model.providers.map((p) => p.id), [model.providers]);
  const { plan, setBar, setMeasure } = useStatusPlan(providerIds);
  const center = centerEntries(model);
  const right = rightEntries(model);
  const byId = new Map(model.providers.map((provider) => [provider.id, provider]));
  const collapsed = plan.collapsedProviders.flatMap((id) => byId.get(id) ?? []);

  return (
    <footer
      ref={setBar}
      aria-label={t('title')}
      className="relative flex h-statusbar shrink-0 items-center gap-0.5 overflow-hidden px-1.5 text-xs text-fg-muted"
    >
      {plan.visibleProviders.map((id) => {
        const provider = byId.get(id);
        return provider ? <UsageChip key={id} provider={provider} level={plan.level} /> : null;
      })}
      {collapsed.length ? <UsageOverflow providers={collapsed} /> : null}
      {model.providers.length ? <span aria-hidden className="mx-1 h-3.5 w-px bg-line" /> : null}
      {center.map((entry) =>
        plan.hidden.has(entry.id) ? null : <span key={entry.id}>{entry.render()}</span>,
      )}
      <span className="min-w-4 flex-1" />
      {right.map((entry) =>
        plan.hidden.has(entry.id) ? null : <span key={entry.id}>{entry.render()}</span>,
      )}

      <div
        ref={setMeasure}
        aria-hidden
        inert
        className="pointer-events-none invisible absolute top-0 left-0 flex w-max items-center"
      >
        {model.providers.flatMap((provider) =>
          usageLevels.map((level) => (
            <span key={`${provider.id}:${level}`} data-measure={`usage:${provider.id}:${level}`}>
              <UsageChip provider={provider} level={level} measure />
            </span>
          )),
        )}
        {model.providers.length > 1 ? (
          <span data-measure="overflow">
            <UsageOverflow providers={model.providers} measure />
          </span>
        ) : null}
        {[...center, ...right].map((entry) => (
          <span key={entry.id} data-measure={`item:${entry.id}`}>
            {entry.render(true)}
          </span>
        ))}
      </div>
    </footer>
  );
}
