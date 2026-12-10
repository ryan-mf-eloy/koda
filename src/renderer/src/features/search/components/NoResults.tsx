import { MessageCircle } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Mascot } from '@/design-system/mascots';
import { Button } from '@/design-system/primitives';
import type { MascotSpec } from '@/domain';

export interface NoResultsProps {
  query: string;
  /** Nova's mascot, when loaded. */
  spec?: MascotSpec;
  onAskNova: () => void;
}

const fallback: MascotSpec = { seed: 'search', shape: 'circle', hue: 'honey', accessory: 'none' };

/** Shown when nothing matches: a waiting mascot and a way out. */
export function NoResults({ query, spec, onAskNova }: NoResultsProps) {
  const { t } = useTranslation('search');
  return (
    <div className="flex animate-fade-up flex-col items-center gap-3 px-6 py-8 text-center">
      <Mascot spec={spec ?? fallback} mood="waiting" size="xl" />
      <div className="flex flex-col gap-1">
        <p className="text-sm font-medium text-fg">{t('noResults.title', { query })}</p>
        <p className="text-xs text-fg-muted">{t('noResults.hint')}</p>
      </div>
      <Button
        variant="secondary"
        size="sm"
        icon={<MessageCircle strokeWidth={1.75} />}
        onClick={onAskNova}
      >
        {t('noResults.askNova')}
      </Button>
    </div>
  );
}
