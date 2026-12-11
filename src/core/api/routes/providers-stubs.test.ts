import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { toKodaError } from '@koda/contracts/errors';
import { meta, type KodaClient } from '@koda/contracts/rpc';
import { createInProcessClient } from '../client';
import { openTestCore } from '../testing';

/**
 * The M2 freeze (breakdown §2.5): every `providers.*` procedure is routed, answers `rpc.not_found`
 * until its package lands, and is not advertised in `capabilities`. Package B (`core/providers`)
 * serves its 16; the catalogue (A) and model-policy (C) ones are still stubs.
 */

let t: ReturnType<typeof openTestCore>;
let client: KodaClient;
beforeEach(() => {
  t = openTestCore();
  client = createInProcessClient(t.core);
});
afterEach(() => t.close());

async function failure(call: Promise<unknown>) {
  try {
    await call;
  } catch (error) {
    return toKodaError(error);
  }
  throw new Error('expected the call to fail');
}

const PROVIDER_PATHS = Object.keys(meta).filter((p) => p.startsWith('providers.'));
const PACKAGE_B = [
  'list',
  'models',
  'addConnection',
  'updateConnection',
  'removeConnection',
  'addCredential',
  'updateCredential',
  'setDefaultCredential',
  'removeCredential',
  'test',
  'syncModels',
  'setModelEnabled',
  'discoverLocal',
  'pullModel',
  'pullProgress',
  'refreshUsage',
].map((name) => `providers.${name}`);

describe('providers.* stubs', () => {
  it('advertises package B and none of the other 11 procedures', async () => {
    expect(PROVIDER_PATHS).toHaveLength(27);
    const { hello } = await client.system.boot({});
    const advertised = hello.capabilities
      .filter((c) => c.startsWith('providers.'))
      .map((c) => c.replace(/@.*$/, ''));
    expect([...advertised].sort()).toEqual([...PACKAGE_B].sort());
  });

  it('answers rpc.not_found for queries and commands with valid input', async () => {
    const calls: Promise<unknown>[] = [
      client.providers.catalogue({ brand: 'anthropic' }),
      client.providers.defaults({}),
      client.providers.setDefaultEffort({ effort: 'high' }),
      client.providers.refreshCatalogue({}),
    ];
    for (const call of calls) expect((await failure(call)).code).toBe('rpc.not_found');
  });
});
