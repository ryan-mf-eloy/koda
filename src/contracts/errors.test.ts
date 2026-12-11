import { describe, expect, it } from 'vitest';
import { ERROR_CATALOGUE, KodaError, isKodaErrorData, toKodaError } from './errors';
import { KodaErrorSchema } from './schemas/error';

describe('KodaError', () => {
  it('takes retryable from the catalogue and carries a message key with params', () => {
    const error = new KodaError('core.datadir_locked', { params: { pid: 42, kind: 'headless' } });
    expect(error.retryable).toBe(false);
    expect(error.messageRef).toEqual({
      key: 'core.datadir_locked',
      params: { pid: 42, kind: 'headless' },
    });
    expect(new KodaError('core.unavailable').retryable).toBe(true);
  });

  it('marks transient failures retryable as L01 §3.7 and L02 §3.1 define', () => {
    for (const code of ['core.internal', 'db.readonly', 'storage.disk_full'] as const) {
      expect(ERROR_CATALOGUE[code].retryable).toBe(true);
      expect(new KodaError(code).retryable).toBe(true);
    }
    expect(ERROR_CATALOGUE['db.corrupt'].retryable).toBe(false);
  });

  it('serialises to the schema shape and back', () => {
    const error = new KodaError('rpc.invalid_input', { detail: 'nonce: too long' });
    const data = error.toJSON();
    expect(KodaErrorSchema.parse(data)).toEqual(data);
    expect(data.message).toEqual({ key: 'rpc.invalid_input' });
    const back = KodaError.fromJSON(data);
    expect(back).toBeInstanceOf(KodaError);
    expect(back.code).toBe('rpc.invalid_input');
    expect(back.detail).toBe('nonce: too long');
  });

  it('turns unknown codes and foreign errors into core.internal', () => {
    const data = { code: 'nope.what', retryable: true, message: { key: 'x' } };
    expect(isKodaErrorData(data)).toBe(true);
    expect(KodaError.fromJSON(data).code).toBe('core.internal');
    expect(toKodaError(new Error('boom')).code).toBe('core.internal');
  });

  it('reads the error carried in an oRPC error data field', () => {
    const wire = { code: 'rpc.forbidden', data: new KodaError('rpc.forbidden').toJSON() };
    expect(toKodaError(wire).code).toBe('rpc.forbidden');
  });
});
