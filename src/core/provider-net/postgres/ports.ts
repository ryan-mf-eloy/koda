import type { Clock } from '../../kernel';
import type { KodaPorts } from '../guarded';
import type { HostResolver } from '../egress';
import type { PostgresOptions } from '@koda/contracts/entities/integrations';

export interface PostgresDeps {
  clock: Clock;
  kodaPorts: KodaPorts;
  resolver?: HostResolver;
  ca?: string;
}
export interface PostgresConnection {
  host: string;
  port: number;
  user: string;
  database: string;
  password: string;
  tls: NonNullable<PostgresOptions['tls']>;
  timeoutSeconds: number;
}
export interface SqlCommand {
  text: string;
  values: string[];
  write: boolean;
}
export interface SqlSink<T> {
  add(names: string[], rows: unknown): void;
  finish(count: number | null): T;
}
export interface PgRequest<T> {
  accountId: string;
  generation: string;
  connection: PostgresConnection;
  command: SqlCommand;
  sink: SqlSink<T>;
  signal?: AbortSignal | undefined;
  guard(): void;
  fresh?: boolean;
}
