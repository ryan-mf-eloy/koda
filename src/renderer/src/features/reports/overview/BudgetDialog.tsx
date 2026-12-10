import { useTranslation } from 'react-i18next';
import { Dialog } from '@/design-system/primitives';
import { BudgetForm } from './BudgetForm';

export interface BudgetDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  current: number;
  projected: number;
}

/** Small dialog to change the monthly budget. */
export function BudgetDialog({ open, onOpenChange, current, projected }: BudgetDialogProps) {
  const { t } = useTranslation('reports');
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      size="sm"
      title={t('budget.dialog.title')}
      description={t('budget.dialog.description')}
      closeLabel={t('common:actions.close')}
    >
      <BudgetForm
        key={String(open)}
        current={current}
        projected={projected}
        onDone={() => onOpenChange(false)}
      />
    </Dialog>
  );
}
