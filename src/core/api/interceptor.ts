import { Buffer } from 'node:buffer';
import { ORPCError, ValidationError } from '@orpc/contract';
import type { ProcedureClientInterceptorOptions } from '@orpc/server';
import { resolveMeta, type ResolvedProcedureMeta } from '@koda/contracts/procedure-meta';
import { principalKind } from '@koda/contracts/principal';
import { procedureMeta, type ProcedurePath } from '@koda/contracts/rpc';
import { KodaError, asKodaError, type Clock, type Logger } from '../kernel';
import { authorizeCall, authorizeInput } from './access';
import type { RpcContext } from './context';
import type { RpcGuards } from './ports';

const STATUS: Partial<Record<string, number>> = {
  'rpc.invalid_input': 400,
  'rpc.forbidden': 403,
  'rpc.not_found': 404,
  'rpc.timeout': 504,
  'rpc.payload_too_large': 413,
  'rpc.rate_limited': 429,
  'core.unavailable': 503,
  'core.shutting_down': 503,
};

/** Turns a `KodaError` into the oRPC error that carries it to the client in `data`. */
export function toWireError(error: KodaError): ORPCError<string, ReturnType<KodaError['toJSON']>> {
  return new ORPCError(error.code, {
    status: STATUS[error.code] ?? 500,
    message: error.code,
    data: error.toJSON(),
  });
}

/** Zod issue paths, without values (L01 §5.10, §10.12). */
function invalidInput(issues: readonly { path?: readonly unknown[] | undefined }[]): KodaError {
  const paths = issues.map(
    (issue) =>
      (issue.path ?? [])
        .map((part) =>
          typeof part === 'object' && part !== null && 'key' in part
            ? String(part.key)
            : String(part),
        )
        .join('.') || '(root)',
  );
  return new KodaError('rpc.invalid_input', { detail: `invalid: ${paths.join(', ')}` });
}

/** oRPC input-validation failures become `rpc.invalid_input`. */
function fromOrpcError(error: ORPCError<string, unknown>): KodaError {
  if (error.cause instanceof ValidationError) return invalidInput(error.cause.issues);
  return new KodaError('core.internal', { detail: `${error.code}: ${error.message}` });
}

function toKoda(error: unknown): KodaError {
  if (error instanceof KodaError) return error;
  if (error instanceof ORPCError) return fromOrpcError(error);
  return asKodaError(error);
}

/** The error without its developer text, for `sensitive` procedures (L01 §3.2). */
function withoutDetail(error: KodaError): KodaError {
  const params = error.messageRef.params;
  return new KodaError(error.code, {
    retryable: error.retryable,
    ...(params ? { params } : {}),
    ...(error.cause ? { cause: error.cause } : {}),
  });
}

/** Size of the input as sent; non-JSON input is left to the schema to refuse. */
function inputBytes(input: unknown): number {
  if (input === undefined) return 0;
  try {
    return Buffer.byteLength(JSON.stringify(input));
  } catch {
    return 0;
  }
}

type Options = ProcedureClientInterceptorOptions<
  RpcContext,
  Record<never, never>,
  Record<never, never>
>;

/** Shape of an oRPC procedure-client interceptor (`@orpc/shared` `Interceptor`). */
export type CallInterceptor = (
  options: Options & { next(options?: Options): Promise<unknown> },
) => Promise<unknown>;

export interface InterceptorDeps {
  clock: Clock;
  logger: Logger;
  guards: RpcGuards;
}

async function parseInput(options: Options): Promise<unknown> {
  const schema = options.procedure['~orpc'].inputSchema;
  if (!schema) return options.input;
  const result = await schema['~standard'].validate(options.input);
  if (result.issues) throw invalidInput(result.issues);
  return result.value;
}

/** Runs `run` under the procedure's server-side deadline (L01 §3.2 `timeoutMs`). */
function withDeadline(
  clock: Clock,
  ms: number,
  outer: AbortSignal | undefined,
  run: (signal: AbortSignal) => Promise<unknown>,
): Promise<unknown> {
  const controller = new AbortController();
  const forward = () => controller.abort(outer?.reason);
  if (outer?.aborted) forward();
  else outer?.addEventListener('abort', forward, { once: true });
  return new Promise((resolve, reject) => {
    const cancel = clock.setTimer(ms, () => {
      controller.abort();
      reject(new KodaError('rpc.timeout', { detail: `${ms} ms` }));
    });
    run(controller.signal)
      .then(resolve, reject)
      .finally(() => {
        cancel();
        outer?.removeEventListener('abort', forward);
      });
  });
}

/**
 * Wraps every procedure call before oRPC's own input validation, enforcing the metadata of L01
 * §3.2 and §5.9: principal, base `access` and static `scope`; `maxInputBytes`; `scopeFor` and
 * `accessFor` on parsed input for remote principals; `timeoutMs`. Maps every failure to a
 * `KodaError` on the wire and logs one line per call, never with input or output, and for a
 * `sensitive` procedure without any error text (L01 §5.10).
 *
 * TODO(P1): rate limit (`guards.rateLimit`), draining gate, idempotency (`guards.idempotency`),
 * stream registry and credit (`guards.streams`). At critical disk (`guards.disk`, L02 §5.12) a
 * command that does not declare `allowedAtCriticalDisk` fails `db.readonly` before it runs.
 */
export function createCallInterceptor(deps: InterceptorDeps): CallInterceptor {
  return async ({ next, ...options }) => {
    const procedure = options.path.join('.');
    const { principal } = options.context;
    const started = deps.clock.now();
    let meta: ResolvedProcedureMeta | undefined;
    let code = 'ok';
    try {
      const declared = procedureMeta(procedure);
      if (!declared) throw new KodaError('rpc.not_found', { detail: procedure });
      meta = resolveMeta(declared);
      const needsInput = authorizeCall(procedure, meta, principal, deps.guards);
      if (
        meta.kind === 'command' &&
        !meta.allowedAtCriticalDisk &&
        deps.guards.disk.state() === 'critical'
      ) {
        throw new KodaError('db.readonly', { detail: 'critical disk' });
      }
      if (inputBytes(options.input) > meta.maxInputBytes) {
        throw new KodaError('rpc.payload_too_large', {
          params: { maxBytes: meta.maxInputBytes },
        });
      }
      if (needsInput) {
        const input = await parseInput(options);
        await authorizeInput(procedure as ProcedurePath, meta, principal, input, deps.guards);
      }
      const timeoutMs = meta.timeoutMs;
      if (timeoutMs === null) return await next(options);
      return await withDeadline(deps.clock, timeoutMs, options.signal, (signal) =>
        next({ ...options, signal }),
      );
    } catch (error) {
      let koda = toKoda(error);
      if (meta?.sensitive && koda.code !== 'rpc.invalid_input') {
        koda = withoutDetail(koda);
        if (koda.code === 'core.internal') deps.logger.error('rpc call failed', { procedure });
      } else if (koda.code === 'core.internal') {
        deps.logger.error('rpc call failed', { procedure, error });
      }
      code = koda.code;
      throw toWireError(koda);
    } finally {
      const ms = deps.clock.now() - started;
      const fields = { procedure, principal: principalKind(principal), ms, code };
      if (ms > 100) deps.logger.info('rpc call', fields);
      else deps.logger.debug('rpc call', fields);
    }
  };
}
