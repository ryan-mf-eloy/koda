import type { ModelDefaults, Provider } from '@/domain';
import { allModels, pickFallback, useProviders } from './store';

const provider = (
  id: string,
  status: Provider['status'],
  modelIds: string[],
  enabled = true,
): Provider => ({
  id,
  brand: 'openai',
  name: id,
  description: '',
  status,
  auth: 'api-key',
  usage: [],
  credentials: [],
  usageState: 'not-applicable',
  enabled: true,
  removable: false,
  maxInFlight: 4,
  maxConcurrentRuns: 4,
  models: modelIds.map((modelId, index) => ({
    id: modelId,
    providerId: id,
    name: modelId,
    slug: modelId,
    contextWindow: 1000,
    inputPricePerMTok: 1,
    outputPricePerMTok: 2,
    capabilities: [],
    enabled,
    tier: index === 0 ? 'flagship' : 'fast',
    efforts: [],
    available: true,
    profileSource: 'catalogue',
    kind: 'chat',
  })),
});

const defaults: ModelDefaults = {
  chat: 'a1',
  coding: 'a1',
  fast: 'a2',
  title: 'a2',
  fallback: { modelId: null, enabled: true, allowCrossing: false },
  effort: 'medium',
};

describe('providers store', () => {
  beforeEach(() => {
    useProviders.getState().hydrate({
      providers: [
        provider('a', 'connected', ['a1', 'a2']),
        provider('b', 'connected', ['b1']),
        provider('g', 'disconnected', ['g1'], false),
      ],
      defaults,
      agents: [],
    });
  });

  it('picks a flagship fallback from another provider', () => {
    expect(useProviders.getState().fallback.modelId).toBe('b1');
    expect(pickFallback([provider('a', 'connected', ['a1'])], defaults)).toBe('a1');
  });

  it('toggling a model updates every derived count', () => {
    useProviders.getState().toggleModel('a2');
    const models = allModels(useProviders.getState().providers);
    expect(models.filter((model) => model.enabled).map((model) => model.id)).toEqual(['a1', 'b1']);
  });

  it('saving a key connects a provider, masks it and turns its models on', () => {
    useProviders.getState().saveKey('g', 'sk-proj-0123456789abcdefABCD');
    const google = useProviders.getState().providers.find((item) => item.id === 'g')!;
    expect(google).toMatchObject({ status: 'connected', maskedKey: 'sk-proj-…ABCD' });
    expect(google.models.every((model) => model.enabled)).toBe(true);
  });

  it('removing a catalog provider disconnects it; removing a custom one deletes it', () => {
    useProviders.getState().remove('a');
    expect(useProviders.getState().providers.find((item) => item.id === 'a')).toMatchObject({
      status: 'disconnected',
      maskedKey: undefined,
    });
    const id = useProviders
      .getState()
      .addProvider({ kind: 'compatible', name: 'Gateway', baseUrl: 'https://x.dev/v1' });
    expect(useProviders.getState().selectedId).toBe(id);
    useProviders.getState().remove(id);
    expect(useProviders.getState().providers.some((item) => item.id === id)).toBe(false);
  });
});
