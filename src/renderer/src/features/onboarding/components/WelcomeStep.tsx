import { useTranslation } from 'react-i18next';
import { Mascot } from '@/design-system/mascots';
import type { MascotSpec } from '@/domain';
import { WipeLeft } from './WipeLeft';

export interface WelcomeStepProps {
  spec: MascotSpec;
}

/** Step 1: the hero mascot says hi. */
export function WelcomeStep({ spec }: WelcomeStepProps) {
  const { t } = useTranslation('onboarding');
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-6 text-center">
      <Mascot spec={spec} mood="success" size="hero" label={t('welcome.mascot')} />
      <div className="flex max-w-sm flex-col gap-2">
        <h1 className="text-3xl font-semibold tracking-tight text-fg">{t('welcome.title')}</h1>
        <p className="text-base text-fg-muted">{t('welcome.pitch')}</p>
      </div>
      <WipeLeft />
    </div>
  );
}
