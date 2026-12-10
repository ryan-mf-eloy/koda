import { useTranslation } from 'react-i18next';
import { Spinner } from '@/design-system/primitives';
import { BrandTile } from './BrandTile';
import { KodaLink } from './KodaLink';

export interface ConnectingStepProps {
  name: string;
  brand: string;
  /** Checking an API key rather than waiting for a browser sign-in. */
  apiKey: boolean;
}

/** Step 2: waiting on the provider. */
export function ConnectingStep({ name, brand, apiKey }: ConnectingStepProps) {
  const { t } = useTranslation('integrations');
  return (
    <div className="flex flex-col items-center gap-4 py-6 text-center" aria-live="polite">
      <KodaLink active>
        <BrandTile brand={brand} size="lg" />
      </KodaLink>
      <div className="flex flex-col items-center gap-1">
        <p className="flex items-center gap-2 text-base font-medium">
          <Spinner size={14} className="text-fg-muted" />
          {t(apiKey ? 'connect.verifying' : 'connect.waiting', { name })}
        </p>
        <p className="text-sm text-fg-muted">
          {t(apiKey ? 'connect.verifyingHint' : 'connect.waitingHint', { name })}
        </p>
      </div>
    </div>
  );
}
