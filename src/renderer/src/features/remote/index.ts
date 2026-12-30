import type { FeatureManifest } from '@/shared/feature';
import en from './i18n/en.json';
import ptBR from './i18n/pt-BR.json';

/** Remote access (L24 §9): the devices, the pairing dialog and what the settings say of the way in. */
export const remoteFeature: FeatureManifest = {
  id: 'remote',
  locales: { en, 'pt-BR': ptBR },
};

export { DeviceList } from './components/DeviceList';
export { PairButton } from './components/PairingDialog';
export { RelaySetup } from './components/RelaySetup';
export { RemoteState } from './components/RemoteState';
export { remoteErrorText } from './lib/text';
