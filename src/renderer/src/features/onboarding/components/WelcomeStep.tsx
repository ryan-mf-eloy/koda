import { useTranslation } from 'react-i18next';
import logo from '@/assets/koda.svg';
import { LookRow } from './LookRow';
import { WipeLeft } from './WipeLeft';

/** Step 1: the face of the app, one line, and how it should look and speak. */
export function WelcomeStep() {
  const { t } = useTranslation('onboarding');
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-6 text-center">
      <img src={logo} alt="Koda" className="size-28 animate-scale-in" />
      <div className="flex max-w-sm flex-col gap-2">
        <h1 className="text-3xl font-semibold tracking-tight text-fg">{t('welcome.title')}</h1>
        <p className="text-base text-balance text-fg-muted">{t('welcome.pitch')}</p>
      </div>
      <LookRow />
      <WipeLeft />
    </div>
  );
}
