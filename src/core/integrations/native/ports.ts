import type { ToolClass } from '@koda/contracts/entities/tool';
import type * as z from 'zod';
import type { Clock } from '../../kernel';
import type { ConnectionTransport } from '../../provider-net';
import type { IntegrationCataloguePort, IntegrationIdentity } from '../ports';

export interface NativeDeps {
  clock: Clock;
  transport: ConnectionTransport;
  catalogue: Pick<IntegrationCataloguePort, 'get'>;
  cliToken?: (binary: 'gh' | 'glab', host: string, signal: AbortSignal) => Promise<string>;
}
export interface NativeContext {
  integrationId: string;
  accountId: string;
  methodIndex: number;
  token?: string | undefined;
  fields?: Readonly<Record<string, string>> | undefined;
  region?: string | undefined;
  configuredOrigin?: string | undefined;
  signal?: AbortSignal | undefined;
}
export interface NativeDefinition {
  name: string;
  scope: string;
  classes: ToolClass[];
  input: z.ZodType;
}
export interface NativeResult {
  data: unknown;
  vendorItemId?: string;
}
export interface NativeConnectors {
  definitions(integrationId: string): NativeDefinition[];
  execute(ctx: NativeContext, name: string, args: unknown): Promise<NativeResult>;
  identity(ctx: NativeContext): Promise<IntegrationIdentity>;
  probeApi(ctx: NativeContext): Promise<IntegrationIdentity>;
  test(ctx: NativeContext): Promise<void>;
  revoke(ctx: NativeContext): Promise<'revoked' | 'manual' | 'cli'>;
  close(): void;
}
