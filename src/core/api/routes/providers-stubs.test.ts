import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { toKodaError } from '@koda/contracts/errors';
import { meta, type KodaClient } from '@koda/contracts/rpc';
import { createInProcessClient } from '../client';
import { openTestCore } from '../testing';

/**
 * The M2 freeze (breakdown §2.5): every `providers.*` procedure is routed, answers `rpc.not_found`
 * until its package lands, and is not advertised in `capabilities`. Landed: package A (catalogue).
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
/** Package C's procedures, served by `core/model-policy` (`routes/model-policy.test.ts`). */
const MODEL_POLICY_PATHS = [
  'providers.defaults',
  'providers.modelUsage',
  'providers.setDefault',
  'providers.setFallback',
  'providers.setDefaultEffort',
];

/** Package A's six procedures (`routes/catalogue.ts`), served since the catalogue landed. */
const CATALOGUE_PATHS = [
  'providers.catalogue',
  'providers.profile',
  'providers.resolveEffort',
  'providers.setModelOverride',
  'providers.setPriceOverride',
  'providers.refreshCatalogue',
];

describe('providers.* stubs', () => {
  it('advertises only the procedures of landed packages', async () => {
    expect(PROVIDER_PATHS).toHaveLength(27);
    const { hello } = await client.system.boot({});
    const served = hello.capabilities
      .filter((c) => c.startsWith('providers.'))
      .map((c) => c.slice(0, c.indexOf('@')));
    expect(served.sort()).toEqual([...CATALOGUE_PATHS, ...MODEL_POLICY_PATHS].sort());
  });

  it('answers rpc.not_found for queries and commands with valid input', async () => {
    const calls: Promise<unknown>[] = [
      client.providers.list({}),
      client.providers.models({}),
      client.providers.addConnection({ kind: 'custom', name: 'Mine' }),
    ];
    for (const call of calls) expect((await failure(call)).code).toBe('rpc.not_found');
  });

  it('opens no pull stream', async () => {
    const error = await failure(
      (async () => {
        const iterator = await client.providers.pullProgress({
          jobId: 'job_01J0000000000000000000000A',
        });
        await iterator.next();
      })(),
    );
    expect(error.code).toBe('rpc.not_found');
  });
});
