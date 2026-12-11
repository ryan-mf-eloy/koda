import { ORPCError, ValidationError } from '@orpc/contract';
import type { ProcedureClientInterceptorOptions } from '@orpc/server';
import { procedureMeta, type ProcedureAccess } from '@koda/contracts/meta';
import { principalKind, type Principal } from '@koda/contracts/principal';
import { KodaError, asKodaError, type Clock, type Logger } from '../kernel';
import type { RpcContext } from './context';

const STATUS: Partial<Record<string, number>> = {
  'rpc.invalid_input': 400,
  'rpc.forbidden': 403,
  'rpc.not_found': 404,
  'rpc.payload_too_large': 413,
  'rpc.rate_limited': 429,
  'core.unavailable': 503,
  'core.shutting_down': 503,
};

/** L01 §5.9 table. Remote principals are not reachable in M0, so device/host scopes are not checked. */
export function isAllowed(access: ProcedureAccess, principal: Principal): boolean {
  const kind = principalKind(principal);
  if (kind === 'local-desktop' || kind === 'system') return true;
  if (access === 'local-only') return false;
  return kind === 'device' || kind === 'host';
}

/** Turns a `KodaError` into the oRPC error that carries it to the client in `data`. */
export function toWireError(error: KodaError): ORPCError<string, ReturnType<KodaError['toJSON']>> {
  return new ORPCError(error.code, {
    status: STATUS[error.code] ?? 500,
    message: error.code,
    data: error.toJSON(),
  });
}

/** oRPC input-validation failures become `rpc.invalid_input` with issue paths and no values. */
function fromOrpcError(error: ORPCError<string, unknown>): KodaError {
  if (error.cause instanceof ValidationError) {
    const paths = error.cause.issues.map((i) => (i.path ?? []).map(String).join('.') || '(root)');
    return new KodaError('rpc.invalid_input', { detail: `invalid: ${paths.join(', ')}` });
  }
  return new KodaError('core.internal', { detail: `${error.code}: ${error.message}` });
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

/**
 * Wraps every procedure call (before input validation): checks the access tag against the
 * principal, maps every failure to a `KodaError` on the wire, and logs one line per call.
 */
export function createCallInterceptor(deps: { clock: Clock; logger: Logger }): CallInterceptor {
  return async ({ next, path, context }) => {
    const procedure = path.join('.');
    const started = deps.clock.now();
    let code = 'ok';
    try {
      const meta = procedureMeta(procedure);
      if (!meta) throw new KodaError('rpc.not_found', { detail: procedure });
      if (!isAllowed(meta.access, context.principal)) throw new KodaError('rpc.forbidden');
      return await next();
    } catch (error) {
      const koda =
        error instanceof KodaError
          ? error
          : error instanceof ORPCError
            ? fromOrpcError(error)
            : asKodaError(error);
      code = koda.code;
      if (koda.code === 'core.internal') deps.logger.error('rpc call failed', { procedure, error });
      throw toWireError(koda);
    } finally {
      const ms = deps.clock.now() - started;
      const fields = { procedure, principal: principalKind(context.principal), ms, code };
      if (ms > 100) deps.logger.info('rpc call', fields);
      else deps.logger.debug('rpc call', fields);
    }
  };
}
