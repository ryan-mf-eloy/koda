/**
 * The error model (L00 §4.4). Every failure crossing the contract is a `KodaError`. Codes are
 * `<module>.<reason>` and defined once by the owning document (RECONCILIATION R17); this file is
 * the catalogue. Zod-free: the renderer may import it as a value. Schema: `schemas/error.ts`.
 */

/** code → whether a client may retry the same call unchanged. */
export const ERROR_CATALOGUE = {
  // L01
  'core.unavailable': { retryable: true },
  'core.starting': { retryable: true },
  'core.shutting_down': { retryable: true },
  'core.internal': { retryable: false },
  'core.no_host': { retryable: false },
  'core.datadir_locked': { retryable: false },
  'core.invalid_config': { retryable: false },
  'rpc.invalid_input': { retryable: false },
  'rpc.forbidden': { retryable: false },
  'rpc.not_found': { retryable: false },
  'rpc.payload_too_large': { retryable: false },
  'rpc.rate_limited': { retryable: true },
  'rpc.timeout': { retryable: true },
  'rpc.cancelled': { retryable: false },
  'contract.incompatible': { retryable: false },
  'idempotency.conflict': { retryable: false },
  // L02
  'db.newer_than_app': { retryable: false },
  'db.migration_tampered': { retryable: false },
  'db.migration_failed': { retryable: false },
  'db.conflict': { retryable: false },
  'db.corrupt': { retryable: false },
  'db.readonly': { retryable: false },
  'db.sqlite_too_old': { retryable: false },
  'storage.disk_full': { retryable: false },
} as const satisfies Record<string, { retryable: boolean }>;

export type KodaErrorCode = keyof typeof ERROR_CATALOGUE;

export type MessageParams = Record<string, string | number>;

/** A translatable message: the client renders `key` with `params` (L00 §4.5). */
export interface MessageRef {
  key: string;
  params?: MessageParams;
}

/** The serialised form of a `KodaError`, as it crosses every boundary. */
export interface KodaErrorData {
  code: string;
  retryable: boolean;
  message: MessageRef;
  /** Developer text; never shown raw, never contains secrets or input values. */
  detail?: string;
  cause?: { code: string };
}

export interface KodaErrorOptions {
  params?: MessageParams;
  detail?: string;
  cause?: { code: string };
  /** Overrides the catalogue default. */
  retryable?: boolean;
}

export function isKnownErrorCode(code: string): code is KodaErrorCode {
  return Object.hasOwn(ERROR_CATALOGUE, code);
}

/**
 * A catalogued failure. Extends `Error` for stack traces, so the structured message lives in
 * `messageRef` on the instance and in `message` on the serialised form (`toJSON()`).
 */
export class KodaError extends Error {
  readonly code: KodaErrorCode;
  readonly retryable: boolean;
  readonly messageRef: MessageRef;
  readonly detail: string | undefined;
  override readonly cause: { code: string } | undefined;

  constructor(code: KodaErrorCode, options: KodaErrorOptions = {}) {
    super(options.detail ? `${code}: ${options.detail}` : code);
    this.name = 'KodaError';
    this.code = code;
    this.retryable = options.retryable ?? ERROR_CATALOGUE[code].retryable;
    this.messageRef = options.params ? { key: code, params: options.params } : { key: code };
    this.detail = options.detail;
    this.cause = options.cause;
  }

  toJSON(): KodaErrorData {
    const data: KodaErrorData = {
      code: this.code,
      retryable: this.retryable,
      message: this.messageRef,
    };
    if (this.detail !== undefined) data.detail = this.detail;
    if (this.cause !== undefined) data.cause = this.cause;
    return data;
  }

  /** Rebuilds an error received over the wire. Unknown codes become `core.internal`. */
  static fromJSON(data: KodaErrorData): KodaError {
    if (!isKnownErrorCode(data.code)) {
      return new KodaError('core.internal', { detail: `unknown error code ${data.code}` });
    }
    const options: KodaErrorOptions = { retryable: data.retryable };
    if (data.message.params) options.params = data.message.params;
    if (data.detail !== undefined) options.detail = data.detail;
    if (data.cause !== undefined) options.cause = data.cause;
    return new KodaError(data.code, options);
  }
}

export function isKodaError(value: unknown): value is KodaError {
  return value instanceof KodaError;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/** Duck-typed check for `KodaErrorData` (used where Zod is not available, e.g. the renderer). */
export function isKodaErrorData(value: unknown): value is KodaErrorData {
  if (!isRecord(value) || !isRecord(value['message'])) return false;
  return (
    typeof value['code'] === 'string' &&
    typeof value['retryable'] === 'boolean' &&
    typeof value['message']['key'] === 'string'
  );
}

/**
 * Converts anything a client caught into a `KodaError`. oRPC carries the serialised error in
 * `ORPCError.data`; transport failures become `core.unavailable`.
 */
export function toKodaError(error: unknown): KodaError {
  if (error instanceof KodaError) return error;
  if (isRecord(error) && isKodaErrorData(error['data'])) return KodaError.fromJSON(error['data']);
  if (error instanceof Error && error.name === 'AbortError') {
    return new KodaError('core.unavailable', { detail: error.message });
  }
  return new KodaError('core.internal', {
    detail: error instanceof Error ? error.message : String(error),
  });
}
