import { Buffer } from 'node:buffer';
import { ORPCError, ValidationError } from '@orpc/contract';
import type { ProcedureClientInterceptorOptions } from '@orpc/server';
import { resolveMeta, type ResolvedProcedureMeta } from '@koda/contracts/procedure-meta';
import { principalKind } from '@koda/contracts/principal';
import { procedureMeta, type ProcedurePath } from '@koda/contracts/rpc';
import { KodaError, asKodaError, type Clock, type Logger } from '../kernel';
import { authorizeCall, authorizeInput } from './access';
import type { RpcContext } from './context';
import { assertAccepting, type Lifecycle } from './lifecycle';
import type { RpcGuards, StreamHandle } from './ports';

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

/**
 * Zod issue paths, without values (L01 §5.10, §10.12). An unknown key is reported by its name
 * under its parent's path (`unrecognized_keys` issues carry the names in `keys`).
 */
function invalidInput(
  issues: readonly { path?: readonly unknown[] | undefined; keys?: unknown }[],
): KodaError {
  const paths = issues.flatMap((issue) => {
    const base = (issue.path ?? []).map((part) =>
      typeof part === 'object' && part !== null && 'key' in part ? String(part.key) : String(part),
    );
    const keys = Array.isArray(issue.keys) ? issue.keys.map(String) : [];
    if (keys.length === 0) return [base.join('.') || '(root)'];
    return keys.map((key) => [...base, key].join('.'));
  });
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
  /** The draining gate (L01 §4.2); absent = always accepting. */
  lifecycle?: Lifecycle | undefined;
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

function idempotencyKeyOf(input: unknown): string | undefined {
  if (input === null || typeof input !== 'object') return undefined;
  const key = (input as { idempotencyKey?: unknown }).idempotencyKey;
  return typeof key === 'string' ? key : undefined;
}

function streamIdOf(input: unknown): string | undefined {
  if (input === null || typeof input !== 'object') return undefined;
  const id = (input as { streamId?: unknown }).streamId;
  return typeof id === 'string' ? id : undefined;
}

function isAsyncIterator(value: unknown): value is AsyncIterator<unknown> {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as { next?: unknown }).next === 'function' &&
    Symbol.asyncIterator in value
  );
}

/**
 * The stream's iterator, releasing its registry slot when it finishes. `return()` aborts the
 * stream's signal first, so a generator suspended on an event wakes up and ends (an async
 * generator queues `return()` behind a pending `next()`).
 */
function releasing(
  inner: AsyncIterator<unknown>,
  handle: StreamHandle,
): AsyncIterator<unknown> & AsyncIterable<unknown> {
  const finish = (): void => handle.release();
  return {
    async next() {
      try {
        const result = await inner.next();
        if (result.done) finish();
        return result;
      } catch (error) {
        finish();
        throw error;
      }
    },
    async return(value?: unknown) {
      handle.abort();
      try {
        return (await inner.return?.(value)) ?? { done: true, value };
      } finally {
        finish();
      }
    },
    async throw(error?: unknown) {
      handle.abort();
      try {
        if (inner.throw) return await inner.throw(error);
        throw error;
      } finally {
        finish();
      }
    },
    [Symbol.asyncIterator]() {
      return this;
    },
  };
}

/**
 * Wraps every procedure call before oRPC's own input validation, enforcing the metadata of L01
 * §3.2, §4.2, §5.7, §5.9 and §5.10, in this order: principal, base `access` and static `scope`;
 * the per-client rate limit; `maxInputBytes`; the draining gate; `scopeFor` and `accessFor` on
 * parsed input for remote principals; the idempotency store for commands with a key (never for a
 * `sensitive` procedure); the stream registry for streams; `timeoutMs`. Maps every failure to a
 * `KodaError` on the wire and logs one line per call, never with input or output, and for a
 * `sensitive` procedure without any error text.
 *
 * At critical disk (`guards.disk`, L02 §5.12) a command that does not declare
 * `allowedAtCriticalDisk` fails `db.readonly` before it runs.
 */
export function createCallInterceptor(deps: InterceptorDeps): CallInterceptor {
  return async ({ next, ...options }) => {
    const procedure = options.path.join('.');
    const { principal, clientId } = options.context;
    const started = deps.clock.now();
    let meta: ResolvedProcedureMeta | undefined;
    let code = 'ok';
    let issues: string | undefined;
    let claimed: { key: string; input: unknown } | undefined;
    try {
      const declared = procedureMeta(procedure);
      if (!declared) throw new KodaError('rpc.not_found', { detail: procedure });
      meta = resolveMeta(declared);
      const path = procedure as ProcedurePath;
      const needsInput = authorizeCall(procedure, meta, principal, deps.guards);
      const retryAfterMs = deps.guards.rateLimit.take(principal, clientId);
      if (retryAfterMs !== null) {
        throw new KodaError('rpc.rate_limited', { params: { retryAfterMs } });
      }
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
      if (deps.lifecycle) assertAccepting(deps.lifecycle, meta);
      const rawKey =
        meta.kind === 'command' && !meta.sensitive ? idempotencyKeyOf(options.input) : undefined;
      let input: unknown = options.input;
      if (needsInput || rawKey !== undefined || meta.kind === 'stream') {
        input = await parseInput(options);
      }
      if (needsInput) await authorizeInput(path, meta, principal, input, deps.guards);
      if (rawKey !== undefined) {
        const stored = await deps.guards.idempotency.lookup({
          key: rawKey,
          principal,
          path,
          input,
        });
        if (stored) return stored.result;
        claimed = { key: rawKey, input };
      }
      let context = options.context;
      let handle: StreamHandle | undefined;
      if (meta.kind === 'stream') {
        const streamId = streamIdOf(input);
        handle = deps.guards.streams.open({
          principal,
          clientId,
          path,
          ...(streamId === undefined ? {} : { streamId }),
        });
        const opened = handle;
        if (options.signal?.aborted) opened.abort();
        else options.signal?.addEventListener('abort', () => opened.abort(), { once: true });
        context = { ...context, stream: opened };
      }
      const timeoutMs = meta.timeoutMs;
      let result: unknown;
      try {
        result =
          timeoutMs === null
            ? await next({ ...options, context, ...(handle ? { signal: handle.signal } : {}) })
            : await withDeadline(deps.clock, timeoutMs, options.signal, (signal) =>
                next({ ...options, context, signal }),
              );
      } catch (error) {
        handle?.release();
        throw error;
      }
      if (claimed) {
        deps.guards.idempotency.record({
          key: claimed.key,
          principal,
          path,
          input: claimed.input,
          result,
        });
        claimed = undefined;
      }
      if (handle) {
        if (!isAsyncIterator(result)) {
          handle.release();
          return result;
        }
        return releasing(result, handle);
      }
      return result;
    } catch (error) {
      if (claimed) deps.guards.idempotency.release({ key: claimed.key, principal });
      let koda = toKoda(error);
      if (meta?.sensitive && koda.code !== 'rpc.invalid_input') {
        koda = withoutDetail(koda);
        if (koda.code === 'core.internal') deps.logger.error('rpc call failed', { procedure });
      } else if (koda.code === 'core.internal') {
        deps.logger.error('rpc call failed', { procedure, error });
      }
      code = koda.code;
      // Issue paths only: `invalidInput` never puts a value in `detail` (L01 §10.12).
      if (koda.code === 'rpc.invalid_input') issues = koda.detail;
      throw toWireError(koda);
    } finally {
      const ms = deps.clock.now() - started;
      const fields = {
        procedure,
        principal: principalKind(principal),
        ms,
        code,
        ...(issues === undefined ? {} : { issues }),
      };
      if (ms > 100) deps.logger.info('rpc call', fields);
      else deps.logger.debug('rpc call', fields);
    }
  };
}
