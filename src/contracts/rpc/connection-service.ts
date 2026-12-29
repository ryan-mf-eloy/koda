import type { ContextCaller } from './context-service';
import type { KodaInputs, KodaOutputs } from './index';

export interface ConnectionCaller extends ContextCaller {
  signal?: AbortSignal | undefined;
}
type Namespace =
  | 'mcp'
  | 'integrations'
  | 'code'
  | 'runtimes'
  | 'providers'
  | 'tasks'
  | 'taskSources'
  | 'workflow'
  | 'automations'
  | 'routines'
  | 'eventSubscriptions'
  | 'bridge'
  | 'channels'
  | 'workers'
  | 'notifications'
  | 'search'
  | 'reports'
  | 'usage'
  | 'status';
type Service<N extends Namespace> = {
  [K in keyof KodaInputs[N] & keyof KodaOutputs[N]]: (
    input: KodaInputs[N][K],
    caller: ConnectionCaller,
  ) => KodaOutputs[N][K] | Promise<KodaOutputs[N][K]>;
};
export type CodeService = Service<'code'>;
export type RuntimesService = Service<'runtimes'>;
export type SubscriptionService = Pick<Service<'providers'>, 'subscriptionOptions'>;
export type McpService = Service<'mcp'>;
export type IntegrationsService = Service<'integrations'>;

/** L17: one module serves the three. */
export interface WorkServices {
  tasks?: Partial<Service<'tasks'>>;
  taskSources?: Partial<Service<'taskSources'>>;
  workflow?: Partial<Service<'workflow'>>;
}
/** L18. */
export interface AutomationServices {
  automations?: Partial<Service<'automations'>>;
  routines?: Partial<Service<'routines'>>;
  eventSubscriptions?: Partial<Service<'eventSubscriptions'>>;
  bridge?: Partial<Service<'bridge'>>;
}
/** L19, and the L25 procedures of M7. */
export interface TeamServices {
  channels?: Partial<Service<'channels'>>;
  workers?: Partial<Service<'workers'>>;
  notifications?: Partial<Service<'notifications'>>;
  search?: Partial<Pick<Service<'search'>, 'inConversation' | 'home'>>;
}
/** L21 reports and the M8 procedures of L22. */
export interface ReportServices {
  reports?: Partial<Service<'reports'>>;
  usage?: Partial<Pick<Service<'usage'>, 'agentStats' | 'costOf' | 'setAlertRule'>>;
  status?: Partial<Pick<Service<'status'>, 'syncNow' | 'openPort' | 'processes'>>;
}
