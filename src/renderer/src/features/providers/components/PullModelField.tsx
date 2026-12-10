import { Download } from 'lucide-react';
import { useEffect, useEffectEvent, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, Input, Progress, toast } from '@/design-system/primitives';
import { useProviders } from '../store';

export interface PullModelFieldProps {
  providerId: string;
}

const STEP_MS = 120;

/** "Pull a model" with simulated download progress. */
export function PullModelField({ providerId }: PullModelFieldProps) {
  const { t } = useTranslation('providers');
  const addLocalModel = useProviders((state) => state.addLocalModel);
  const [name, setName] = useState('');
  const [pulling, setPulling] = useState<string | null>(null);
  const [progress, setProgress] = useState(0);

  const tick = useEffectEvent(() => {
    if (!pulling) return;
    const next = Math.min(1, progress + 0.07 + ((progress * 10) % 3) / 100);
    if (next >= 1) {
      addLocalModel(providerId, pulling);
      toast({ tone: 'success', title: t('toast.pulled', { name: pulling }) });
      setPulling(null);
      setProgress(0);
      return;
    }
    setProgress(next);
  });

  useEffect(() => {
    if (!pulling) return;
    const timer = window.setInterval(tick, STEP_MS);
    return () => window.clearInterval(timer);
  }, [pulling]);

  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-xs font-medium text-fg-secondary">{t('local.pull')}</span>
      {pulling ? (
        <div
          className="flex flex-col gap-1.5 rounded-lg border border-line bg-inset px-3 py-2.5"
          aria-live="polite"
        >
          <div className="flex items-baseline justify-between text-xs">
            <span className="font-mono">{pulling}</span>
            <span className="text-fg-muted tabular">{Math.round(progress * 100)}%</span>
          </div>
          <Progress value={progress} aria-label={t('local.pulling', { name: pulling })} />
        </div>
      ) : (
        <form
          className="flex items-center gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            const slug = name.trim();
            if (!slug) return;
            setPulling(slug);
            setName('');
          }}
        >
          <Input
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="gemma3:12b"
            spellCheck={false}
            aria-label={t('local.pull')}
            containerClassName="flex-1"
            className="font-mono"
          />
          <Button
            type="submit"
            variant="secondary"
            icon={<Download strokeWidth={1.75} />}
            disabled={!name.trim()}
          >
            {t('local.pullAction')}
          </Button>
        </form>
      )}
    </div>
  );
}
