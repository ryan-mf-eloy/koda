import { mockServices } from './mock';
import type { KodaServices } from './types';

export type { AgentActivityScript, KodaServices } from './types';
export { useResource, type Resource } from './use-resource';

/** The active data layer. Features import this, never src/mocks directly. */
export const services: KodaServices = mockServices;
