import { APICallError, RetryError } from 'ai';
import { KodaError, isKodaError } from '../kernel';
import type { SecretRedactor } from '../secrets';
import { mapHttpFailure, type ProviderFailure } from './error-map';

/**
 * Whatever an AI SDK call throws → a `ProviderFailure` (L04 §6). Only the status, the response
 * headers and the response body of an `APICallError` are used: its `url`, `requestBodyValues` and
 * message (which may quote the prompt) never reach a `KodaError`. Failures raised by the funnel
 * (timeouts, refused egress, body caps) are already `KodaError`s and pass unchanged.
 */

function causes(error: unknown): unknown[] {
  const out: unknown[] = [];
  let current: unknown = error;
  for (let i = 0; i < 8 && current !== undefined && current !== null; i += 1) {
    out.push(current);
    if (RetryError.isInstance(current)) current = current.lastError;
    else if (current instanceof Error) current = current.cause;
    else break;
  }
  return out;
}

export function receivedSuccessfulResponse(error: unknown): boolean {
  return causes(error).some(
    (item) =>
      APICallError.isInstance(item) &&
      item.statusCode !== undefined &&
      item.statusCode >= 200 &&
      item.statusCode < 300,
  );
}

function isAbort(error: unknown): boolean {
  return error instanceof Error && (error.name === 'AbortError' || error.name === 'TimeoutError');
}

export function sdkFailure(
  error: unknown,
  redactor: Pick<SecretRedactor, 'redact'>,
  now: number,
  signal?: AbortSignal,
): ProviderFailure {
  if (signal?.aborted) {
    // An abort whose reason is a timeout (the connection test's deadline) is a timeout.
    const reason: unknown = signal.reason;
    const timedOut = reason instanceof Error && reason.name === 'TimeoutError';
    return {
      error: new KodaError(timedOut ? 'provider.timeout' : 'rpc.cancelled'),
      retryAfterMs: undefined,
    };
  }
  for (const item of causes(error)) {
    if (isKodaError(item)) return { error: item, retryAfterMs: undefined };
    if (APICallError.isInstance(item) && item.statusCode !== undefined) {
      return mapHttpFailure(
        {
          status: item.statusCode,
          headers: new Headers(item.responseHeaders ?? {}),
          body: item.responseBody ?? '',
        },
        redactor,
        now,
      );
    }
  }
  if (causes(error).some(isAbort))
    return { error: new KodaError('provider.timeout'), retryAfterMs: undefined };
  if (causes(error).some((e) => APICallError.isInstance(e)))
    return { error: new KodaError('provider.unreachable'), retryAfterMs: undefined };
  // A response the SDK could not parse (`TypeValidationError`, `JSONParseError`, …).
  return {
    error: new KodaError('provider.bad_response', { detail: 'unexpected model response' }),
    retryAfterMs: undefined,
  };
}
