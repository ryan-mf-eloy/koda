import type { FeatureManifest } from '@/shared/feature';
import en from './i18n/en.json';
import ptBR from './i18n/pt-BR.json';

/** Updates and safe mode (L29 §9, L01 §5.3, §5.5): what the shell and About show of them. */
export const updatesFeature: FeatureManifest = {
  id: 'updates',
  locales: { en, 'pt-BR': ptBR },
};

export { SafeModeBanner } from './components/SafeModeBanner';
export { UpdateActions } from './components/UpdateActions';
export { UpdatesFeed } from './components/UpdatesFeed';
export { UpdateStatus } from './components/UpdateStatus';
export { useUpdates } from './lib/store';
