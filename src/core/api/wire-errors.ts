import { Buffer } from 'node:buffer';
import { ORPCError, ValidationError } from '@orpc/contract';
import { KodaError, asKodaError } from '../kernel';

/** How errors cross the wire (L01 §3.7, §5.10): status codes, input issues, sensitive stripping. */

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
export function invalidInput(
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

export function toKoda(error: unknown): KodaError {
  if (error instanceof KodaError) return error;
  if (error instanceof ORPCError) return fromOrpcError(error);
  return asKodaError(error);
}

/** The error without its developer text, for `sensitive` procedures (L01 §3.2). */
export function withoutDetail(error: KodaError): KodaError {
  const params = error.messageRef.params;
  return new KodaError(error.code, {
    retryable: error.retryable,
    ...(params ? { params } : {}),
    ...(error.cause ? { cause: error.cause } : {}),
  });
}

/** Size of the input as sent; non-JSON input is left to the schema to refuse. */
export function inputBytes(input: unknown): number {
  if (input === undefined) return 0;
  try {
    return Buffer.byteLength(JSON.stringify(input));
  } catch {
    return 0;
  }
}
