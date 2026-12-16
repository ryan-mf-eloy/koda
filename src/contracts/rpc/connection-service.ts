import type { ContextCaller } from './context-service';
import type { KodaInputs, KodaOutputs } from './index';

export interface ConnectionCaller extends ContextCaller {
  signal?: AbortSignal | undefined;
}
type Service<N extends 'mcp' | 'integrations'> = {
  [K in keyof KodaInputs[N] & keyof KodaOutputs[N]]: (
    input: KodaInputs[N][K],
    caller: ConnectionCaller,
  ) => KodaOutputs[N][K] | Promise<KodaOutputs[N][K]>;
};
export type McpService = Service<'mcp'>;
export type IntegrationsService = Service<'integrations'>;
