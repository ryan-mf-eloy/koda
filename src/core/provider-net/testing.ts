import type { SecretRef } from '@koda/contracts/entities/vault';
import { FakeClock } from '../kernel';
import type { ResolveOptions } from '../secrets';
import { createEgress, type HostResolver } from './egress';
import { createFunnel, type CallPolicy, type Funnel } from './funnel';
import { createTransport, type ProxyConfig, type Transport } from './transport';

/** Test helpers of provider-net (not exported from `index.ts`). */

/** A recognisable fake key: the canary tests search every output for it. */
export const CANARY_KEY = 'sk-canary-7f3a9c2e5b1d4086a1b2c3d4e5f60718';
export const CANARY_REF = 'secret://sec_01JZ0000000000000000000000' as SecretRef;

export interface FakeSecrets {
  resolve(ref: SecretRef, options?: ResolveOptions): string;
  calls: { ref: SecretRef; options: ResolveOptions | undefined }[];
}

export function fakeSecrets(value = CANARY_KEY): FakeSecrets {
  const calls: FakeSecrets['calls'] = [];
  return {
    calls,
    resolve(ref, options) {
      calls.push({ ref, options });
      return value;
    },
  };
}

export interface TestFunnel {
  funnel: Funnel;
  clock: FakeClock;
  secrets: FakeSecrets;
  transport: Transport;
  lookups: string[];
}

export function testFunnel(
  options: {
    userHosts?: string[];
    resolver?: HostResolver;
    proxy?: ProxyConfig;
    clock?: FakeClock;
    compiledHosts?: string[];
  } = {},
): TestFunnel {
  const clock = options.clock ?? new FakeClock();
  const secrets = fakeSecrets();
  const lookups: string[] = [];
  const resolver: HostResolver = (host) => {
    lookups.push(host);
    return options.resolver ? options.resolver(host) : Promise.reject(new Error('no DNS in tests'));
  };
  const egress = createEgress({
    resolver,
    userHosts: { hosts: () => options.userHosts ?? [] },
    ...(options.compiledHosts ? { compiledHosts: options.compiledHosts } : {}),
  });
  const transport = createTransport(options.proxy ?? {});
  return {
    funnel: createFunnel({ egress, transport, secrets, clock }),
    clock,
    secrets,
    transport,
    lookups,
  };
}

export function policy(overrides: Partial<CallPolicy> = {}): CallPolicy {
  return {
    firstByteMs: 90_000,
    idleMs: 120_000,
    maxBodyBytes: 1_000_000,
    maxRedirects: 3,
    ...overrides,
  };
}

/** Waits (real time, bounded) until `predicate` holds; for sockets the fake clock cannot drive. */
export async function until(predicate: () => boolean, tries = 20_000): Promise<void> {
  for (let i = 0; i < tries && !predicate(); i += 1) {
    await new Promise<void>((resolve) => setImmediate(resolve));
  }
  if (!predicate()) throw new Error('condition not reached');
}
