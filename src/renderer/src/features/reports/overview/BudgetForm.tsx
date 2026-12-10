import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, Field, Input, Switch, toast } from '@/design-system/primitives';
import { useReportsStore } from '../lib/reports-store';
import { useFormatters } from '../lib/use-formatters';

export interface BudgetFormProps {
  current: number;
  projected: number;
  onDone: () => void;
}

/** Amount, presets and alert toggle; owns its draft so it resets on every open. */
export function BudgetForm({ current, projected, onDone }: BudgetFormProps) {
  const { t } = useTranslation('reports');
  const f = useFormatters();
  const setBudget = useReportsStore((s) => s.setBudget);
  const [value, setValue] = useState(String(Math.round(current)));
  const [alert, setAlert] = useState(true);
  const amount = Number(value);
  const invalid = !Number.isFinite(amount) || amount <= 0;
  const suggested = Math.ceil((projected * 1.1) / 50) * 50;

  const submit = () => {
    if (invalid) return;
    setBudget(amount);
    toast({ title: t('budget.dialog.saved', { amount: f.wholeCost(amount) }), tone: 'success' });
    onDone();
  };

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <Field
        label={t('budget.dialog.amount')}
        error={invalid ? t('budget.dialog.invalid') : undefined}
        hint={t('budget.dialog.hint', { projected: f.cost(projected) })}
      >
        <Input
          inputMode="decimal"
          value={value}
          onChange={(event) => setValue(event.target.value.replace(/[^\d.]/g, ''))}
          leading={<span className="text-fg-muted">{f.currency}</span>}
          trailing={<span className="text-xs text-fg-muted">{t('budget.dialog.perMonth')}</span>}
          autoFocus
        />
      </Field>
      <div className="flex flex-wrap gap-1.5">
        {[500, 1000, 1500, suggested].map((preset, i) => (
          <Button
            key={`${preset}-${i}`}
            type="button"
            size="sm"
            variant={amount === preset ? 'secondary' : 'outline'}
            onClick={() => setValue(String(preset))}
          >
            {i === 3
              ? t('budget.dialog.suggested', { amount: f.wholeCost(preset) })
              : f.wholeCost(preset)}
          </Button>
        ))}
      </div>
      <Switch checked={alert} onCheckedChange={setAlert} label={t('budget.dialog.alert')} />
      <div className="-mx-5 mt-1 flex justify-end gap-2 border-t border-line px-5 pt-3">
        <Button type="button" variant="ghost" onClick={onDone}>
          {t('common:actions.cancel')}
        </Button>
        <Button type="submit" variant="primary" disabled={invalid}>
          {t('common:actions.save')}
        </Button>
      </div>
    </form>
  );
}
