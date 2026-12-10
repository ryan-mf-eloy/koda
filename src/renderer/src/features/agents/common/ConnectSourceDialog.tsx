import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BrandIcon, brandLabel } from '@/design-system/brands';
import { Button, Checkbox, Dialog } from '@/design-system/primitives';
import {
  sourcePicks,
  sourceUnit,
  type KnowledgeSourceBrand,
  type SourcePickId,
} from '../lib/knowledge';

export interface ConnectSourceDialogProps {
  /** The source being connected; null keeps the dialog closed. */
  brand: KnowledgeSourceBrand | null;
  onOpenChange: (open: boolean) => void;
  onConnect: (brand: KnowledgeSourceBrand, picks: { name: string; items: number }[]) => void;
}

/** Mock connection: pick which folders, pages or repositories the agent may read. */
export function ConnectSourceDialog({ brand, onOpenChange, onConnect }: ConnectSourceDialogProps) {
  const { t } = useTranslation('agents');
  const [picked, setPicked] = useState<Set<SourcePickId>>(() => new Set(['specs']));
  // The brand outlives `open` so the dialog keeps its text while it animates out.
  const [shown, setShown] = useState<KnowledgeSourceBrand | null>(brand);
  if (brand && brand !== shown) {
    setShown(brand);
    setPicked(new Set(['specs']));
  }
  if (!shown) return null;
  const name = brandLabel(shown);
  const unit = sourceUnit[shown];

  const submit = () => {
    onConnect(
      shown,
      sourcePicks
        .filter((pick) => picked.has(pick.id))
        .map((pick) => ({ name: t(`knowledge.connect.picks.${pick.id}`), items: pick.items })),
    );
    onOpenChange(false);
  };

  return (
    <Dialog
      open={brand !== null}
      onOpenChange={onOpenChange}
      size="sm"
      title={
        <span className="flex items-center gap-2">
          <BrandIcon brand={shown} size={20} color label={null} />
          {t('knowledge.connect.dialogTitle', { name })}
        </span>
      }
      description={t(`knowledge.connect.choose.${unit}`)}
      closeLabel={t('common:actions.close')}
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            {t('common:actions.cancel')}
          </Button>
          <Button variant="primary" disabled={picked.size === 0} onClick={submit}>
            {t('knowledge.connect.submit')}
          </Button>
        </>
      }
    >
      <fieldset className="flex flex-col gap-1">
        <legend className="sr-only">{t(`knowledge.connect.unit.${unit}`)}</legend>
        {sourcePicks.map((pick) => (
          <div
            key={pick.id}
            className="flex items-center justify-between gap-3 rounded-md px-2 py-1.5 hover:bg-hover"
          >
            <Checkbox
              checked={picked.has(pick.id)}
              onCheckedChange={(value) =>
                setPicked((current) => {
                  const next = new Set(current);
                  if (value === true) next.add(pick.id);
                  else next.delete(pick.id);
                  return next;
                })
              }
              label={t(`knowledge.connect.picks.${pick.id}`)}
            />
            <span className="text-xs text-fg-muted tabular">
              {t('knowledge.connect.items', { count: pick.items })}
            </span>
          </div>
        ))}
      </fieldset>
      <p className="mt-3 text-xs text-fg-muted">{t('knowledge.connect.syncHint')}</p>
    </Dialog>
  );
}
