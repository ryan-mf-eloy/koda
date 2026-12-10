import { useTranslation } from 'react-i18next';
import { AgentAvatar, Mascot, type AvatarAgent } from '@/design-system/mascots';
import { Button } from '@/design-system/primitives';
import type { MascotSpec } from '@/domain';

export interface NoResultsProps {
  query: string;
  /** Nova, when loaded. */
  nova?: AvatarAgent;
  onAskNova: () => void;
}

const fallback: MascotSpec = { seed: 'search', shape: 'circle', hue: 'honey', accessory: 'none' };

/** Shown when nothing matches: a waiting mascot and a way out. */
export function NoResults({ query, nova, onAskNova }: NoResultsProps) {
  const { t } = useTranslation('search');
  return (
    <div className="flex animate-fade-up flex-col items-center gap-3 px-6 py-8 text-center">
      <Mascot spec={nova?.mascot ?? fallback} mood="waiting" size="xl" />
      <div className="flex flex-col gap-1">
        <p className="text-sm font-medium text-fg">{t('noResults.title', { query })}</p>
        <p className="text-xs text-fg-muted">{t('noResults.hint')}</p>
      </div>
      <Button
        variant="secondary"
        size="sm"
        icon={
          nova ? (
            <AgentAvatar agent={nova} size={16} label={null} showStatus={false} animated={false} />
          ) : undefined
        }
        onClick={onAskNova}
      >
        {t('noResults.askNova')}
      </Button>
    </div>
  );
}
