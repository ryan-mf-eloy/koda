import { mockServices } from './mock';
import type { KodaServices } from './types';

export type { AgentActivityScript, KodaServices } from './types';
export { useResource, type Resource } from './use-resource';
export { coreClient } from './transport';
export { useCoreInfo, type CoreInfoState } from './use-core-info';

/** The active data layer. Features import this, never src/mocks directly. */
export const services: KodaServices = mockServices;
