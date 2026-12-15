import { describe, expect, it } from 'vitest';
import type { ModelProfile } from '@koda/contracts/entities/model';
import type { PriceRule } from '@koda/contracts/entities/price';
import { KodaError } from '../../kernel';
import type { ConnectionInfo, ModelInfo, ProviderDirectory } from '../../providers';
import { catalogueFetchOf, modelDirectoryOf } from './catalogue';
import { late } from './late';
import { policyDirectoryOf } from './model-policy';
import { effortMapperOf, userHostsOf } from './provider-net';
import { catalogueLookupOf, priceLookupOf } from './providers';
import { localModelsOf, priceRulesOf } from './usage';

/** The ports compose writes between M2 modules (breakdown §2.5), each over small fakes. */

const PRV = 'prv_01JF0000000000000000000001';
const LOCAL_PRV = 'prv_01JF0000000000000000000002';
const PROFILE: ModelProfile = {
  slug: 'm',
  name: 'M',
  family: 'f',
  kind: 'chat',
  tier: 'flagship',
  input: ['text'],
  output: ['text'],
  tools: true,
  structuredOutput: false,
  code: false,
  contextWindow: 128_000,
  maxOutput: 8_192,
  promptCaching: 'none',
  cacheTtls: [],
  nativeCompaction: null,
  contextEditing: false,
  nativeToolSearch: false,
  tokenCountEndpoint: false,
  webSearch: false,
  computerUse: null,
  efforts: ['low', 'high'],
  defaultEffort: 'low',
  effortMap: {},
  runtime: 'native',
  deprecated: false,
  openWeights: false,
};
const RULE = { base: { input: 1, output: 2 } } as unknown as PriceRule;

function connection(over: Partial<ConnectionInfo>): ConnectionInfo {
  return {
    id: PRV,
    brand: 'openai',
    name: 'OpenAI',
    baseUrl: null,
    catalogueProvider: 'openai',
    enabled: true,
    removable: false,
    status: 'connected',
    defaultCredentialId: 'crd_01JF0000000000000000000001',
    defaultCredentialKind: 'api-key',
    ...over,
  };
}

function model(over: Partial<ModelInfo>): ModelInfo {
  return {
    id: `${PRV}:m`,
    connectionId: PRV,
    slug: 'm',
    catalogueKey: 'openai/m',
    profile: PROFILE,
    profileSource: 'catalogue',
    enabled: true,
    available: true,
    priceRuleId: null,
    ...over,
  };
}

function directory(): ProviderDirectory {
  const connections = [
    connection({}),
    connection({
      id: LOCAL_PRV,
      brand: 'ollama',
      removable: true,
      defaultCredentialKind: 'local',
      defaultCredentialId: 'crd_01JF0000000000000000000002',
    }),
  ];
  const models = [model({}), model({ id: `${LOCAL_PRV}:l`, connectionId: LOCAL_PRV, slug: 'l' })];
  return {
    connections: () => connections,
    connection: (id) => connections.find((c) => c.id === id),
    isConnected: () => true,
    credentials: () => [],
    credential: (id) =>
      id === 'crd_01JF0000000000000000000002'
        ? {
            id,
            connectionId: LOCAL_PRV,
            kind: 'local',
            status: 'ok',
            rotateOnLimit: false,
            secret: null,
          }
        : undefined,
    model: (id) => models.find((m) => m.id === id),
    models: (id) => models.filter((m) => id === undefined || m.connectionId === id),
  };
}

function providersLate() {
  const p = late<{ directory: ProviderDirectory; userBaseUrls(): string[] }>('providers');
  p.set({
    directory: directory(),
    userBaseUrls: () => ['http://192.168.1.20:11434', 'not a url', 'https://llm.example.com/v1'],
  });
  return p;
}

describe('compose adapters between M2 modules', () => {
  it('prices a ledger row by model id through the directory and the catalogue key', () => {
    const asked: string[] = [];
    const prices = priceRulesOf(
      {
        priceRules: {
          priceRuleAt: (key) => {
            asked.push(key);
            return {
              id: 'prr_01JF0000000000000000000001',
              version: 3,
              source: 'models.dev',
              effectiveFrom: 0,
              rule: RULE,
            };
          },
          current: () => null,
        },
      },
      providersLate(),
    );
    expect(prices.priceRuleAt(`${PRV}:m`, 10)).toEqual({
      id: 'prr_01JF0000000000000000000001',
      version: 3,
      rule: RULE,
    });
    expect(asked).toEqual(['openai/m']);
    // A draft's 1-token test names a bare slug: unknown, never guessed.
    expect(prices.priceRuleAt('m', 10)).toBeNull();
  });

  it('a model is local when its connection defaults to a local credential', () => {
    const local = localModelsOf(providersLate());
    expect(local.isLocal(`${LOCAL_PRV}:l`)).toBe(true);
    expect(local.isLocal(`${PRV}:m`)).toBe(false);
    expect(local.isLocal('unknown')).toBe(false);
  });

  it('gives the catalogue the seeded brand row and model rows', () => {
    const dir = modelDirectoryOf(providersLate());
    expect(dir.brandConnection('openai')).toBe(PRV);
    expect(dir.brandConnection('anthropic')).toBeNull();
    expect(dir.model(`${LOCAL_PRV}:l`)).toMatchObject({ brand: 'ollama', local: true });
  });

  it('maps provider-net catalogue fetches to the catalogue shape', async () => {
    const body = new Uint8Array([1]);
    const answers = [
      { status: 'not-modified' as const },
      { status: 'ok' as const, body, etag: 'e1' },
    ];
    const etags: unknown[] = [];
    const fetch = catalogueFetchOf({
      get: () => ({
        fetchCatalogue: (input) => {
          etags.push(input.etag);
          const next = answers.shift();
          return next
            ? Promise.resolve(next)
            : Promise.reject(new KodaError('provider.unreachable'));
        },
      }),
      set: () => {},
      isSet: () => true,
    });
    const request = { etag: 'e0', timeoutMs: 15_000, maxBytes: 1 };
    expect(await fetch.fetchCatalogue(request)).toEqual({ notModified: true });
    expect(await fetch.fetchCatalogue(request)).toEqual({ notModified: false, body, etag: 'e1' });
    await expect(fetch.fetchCatalogue(request)).rejects.toMatchObject({
      code: 'provider.unreachable',
    });
    expect(etags).toEqual(['e0', 'e0', 'e0']);
  });

  it('looks a slug up by catalogue key and merges its profile for the connection brand', () => {
    const asked: unknown[] = [];
    const lookup = catalogueLookupOf({
      catalogue: {
        lookup: (provider, slug) => (slug === 'm' ? `${provider}/m` : undefined),
        brandModels: () => [],
        profile: (request) => {
          asked.push(request);
          return { profile: PROFILE, sources: {}, profileSource: 'override' };
        },
        onRefreshed: () => () => {},
      },
    });
    expect(lookup.lookup('openai', 'm', 'custom')).toEqual({
      catalogueKey: 'openai/m',
      profile: PROFILE,
      source: 'override',
    });
    expect(asked).toEqual([{ brand: 'custom', catalogueKey: 'openai/m', slug: 'm' }]);
    expect(lookup.lookup('openai', 'nope', 'openai')).toBeNull();
    const current = priceLookupOf({
      priceRules: {
        priceRuleAt: () => null,
        current: () => ({
          id: 'prr_01JF0000000000000000000001',
          version: 1,
          source: 'user',
          effectiveFrom: 0,
          rule: RULE,
        }),
      },
    });
    expect(current.current('openai/m')).toEqual({
      id: 'prr_01JF0000000000000000000001',
      rule: RULE,
    });
  });

  it('hands provider-net the effort fragment, or nothing when the mapping is empty', () => {
    const mapper = effortMapperOf({
      effort: {
        resolve: () => ({ effective: 'low', adjusted: false }),
        native: (_profile, level) => ({
          effective: level,
          adjusted: false,
          providerOptions: level === 'high' ? { openai: { reasoningEffort: 'high' } } : {},
        }),
      },
    });
    expect(mapper.native(PROFILE, 'high')).toEqual({ openai: { reasoningEffort: 'high' } });
    expect(mapper.native(PROFILE, 'low')).toBeNull();
  });

  it('gives the egress allow-list the hosts of stored user base URLs', () => {
    expect(userHostsOf(providersLate()).hosts()).toEqual(['192.168.1.20', 'llm.example.com']);
  });

  it('gives model-policy connection status and the L21 source of each credential', () => {
    const dir = policyDirectoryOf(directory());
    expect(dir.connections().map((c) => [c.id, c.status, c.source])).toEqual([
      [PRV, 'connected', 'api'],
      [LOCAL_PRV, 'connected', 'local'],
    ]);
    expect(dir.model(`${PRV}:m`)).toEqual({
      id: `${PRV}:m`,
      connectionId: PRV,
      kind: 'chat',
      tier: 'flagship',
      runtime: 'native',
      enabled: true,
      available: true,
    });
    expect(dir.credential('crd_01JF0000000000000000000002')).toEqual({
      id: 'crd_01JF0000000000000000000002',
      connectionId: LOCAL_PRV,
      source: 'local',
    });
    expect(dir.models(LOCAL_PRV).map((m) => m.id)).toEqual([`${LOCAL_PRV}:l`]);
  });
});
