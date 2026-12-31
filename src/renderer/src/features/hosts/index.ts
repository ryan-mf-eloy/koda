import type { FeatureManifest } from '@/shared/feature';
import en from './i18n/en.json';
import ptBR from './i18n/pt-BR.json';

/** Hosts over SSH (L24b §9): their part of Settings and what other screens say of a host. */
export const hostsFeature: FeatureManifest = {
  id: 'hosts',
  locales: { en, 'pt-BR': ptBR },
};

export { AddHostButton, HostList, type HostAutonomySlots } from './components/HostList';
export { HostName } from './components/HostName';
export { CleanupFacts } from './components/CleanupFacts';
export { ConnectHost } from './components/ConnectHost';
export { CopyCommand } from './components/CopyCommand';
export { LastSync } from './components/LastSync';
export { HostDot } from './components/HostDot';
export { useMetricsText } from './components/HostMetricsLine';
export { HostFolderField } from './components/HostFolderField';
export { HostQuestions } from './components/HostQuestions';
export { HostRuntimesOf } from './components/HostRuntimesOf';
export { HostSelect, type HostSelectProps } from './components/HostSelect';
export { LOCAL_HOST, useHere, useHostName, useHosts, useRemoteHost } from './hooks/use-hosts';
export { connectHost } from './lib/questions';
export { hostState, isAstray } from './lib/state';
