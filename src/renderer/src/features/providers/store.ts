import { create } from 'zustand';
import type { Agent, ID, Model, ModelDefaults, Provider, ReasoningEffort, Role } from '@/domain';
import { loadAgentViews, services } from '@/services';
import { maskKey } from './lib/mask';

export type ProvidersTab = 'providers' | 'models' | 'defaults';
export type DefaultRole = Role;

export interface ProvidersData {
  providers: Provider[];
  defaults: ModelDefaults;
  agents: Agent[];
}

export interface NewProvider {
  kind: 'catalog' | 'compatible' | 'local';
  /** Existing provider id when `kind` is `catalog`. */
  providerId?: ID;
  name: string;
  baseUrl?: string;
  key?: string;
}

interface ProvidersState extends ProvidersData {
  status: 'idle' | 'loading' | 'ready';
  tab: ProvidersTab;
  /** Provider whose detail is open in the Providers tab; `null` shows the list. */
  selectedId: ID | null;
  addOpen: boolean;
  /** Model shown in the Models tab drawer. */
  drawerModelId: ID | null;
  /** Providers added by hand (OpenAI-compatible or extra local servers). */
  customIds: ID[];
  fallback: { modelId: ID | null; enabled: boolean };
  defaultEffort: ReasoningEffort;

  load: () => Promise<void>;
  hydrate: (data: ProvidersData) => void;
  setTab: (tab: ProvidersTab) => void;
  /** Opens a provider's detail; `null` goes back to the list. */
  select: (id: ID | null) => void;
  setAddOpen: (open: boolean) => void;
  openModel: (id: ID | null) => void;

  toggleModel: (modelId: ID) => void;
  setDefault: (role: DefaultRole, modelId: ID) => void;
  setFallback: (patch: Partial<ProvidersState['fallback']>) => void;
  setDefaultEffort: (effort: ReasoningEffort) => void;
  setAuth: (providerId: ID, auth: Provider['auth']) => void;
  setBaseUrl: (providerId: ID, baseUrl: string) => void;
  saveKey: (providerId: ID, key: string) => void;
  remove: (providerId: ID) => void;
  addProvider: (input: NewProvider) => ID;
  addLocalModel: (providerId: ID, slug: string) => void;
}

/** Every model across providers, in provider order. */
export function allModels(providers: Provider[]): Model[] {
  return providers.flatMap((provider) => provider.models);
}

/** A flagship from a different provider than the chat default, so a limit there doesn't stop work. */
export function pickFallback(providers: Provider[], defaults: ModelDefaults): ID | null {
  const chatProvider = allModels(providers).find((model) => model.id === defaults.chat)?.providerId;
  const candidate = providers
    .filter((provider) => provider.status === 'connected' && provider.id !== chatProvider)
    .flatMap((provider) => provider.models)
    .find((model) => model.enabled && model.tier === 'flagship');
  return candidate?.id ?? defaults.chat;
}

let customCounter = 0;

export const useProviders = create<ProvidersState>((set, get) => {
  const patch = (id: ID, change: (provider: Provider) => Provider) =>
    set((state) => ({
      providers: state.providers.map((provider) =>
        provider.id === id ? change(provider) : provider,
      ),
    }));

  return {
    providers: [],
    agents: [],
    defaults: {
      chat: null,
      coding: null,
      fast: null,
      title: null,
      fallback: { modelId: null, enabled: true, allowCrossing: false },
      effort: 'medium',
    },
    status: 'idle',
    tab: 'providers',
    selectedId: null,
    addOpen: false,
    drawerModelId: null,
    customIds: [],
    fallback: { modelId: null, enabled: true },
    defaultEffort: 'medium',

    load: async () => {
      if (get().status !== 'idle') return;
      set({ status: 'loading' });
      const [providers, defaults, agents] = await Promise.all([
        services.providers.list(),
        services.providers.defaults(),
        loadAgentViews(),
      ]);
      get().hydrate({ providers, defaults, agents });
    },

    hydrate: ({ providers, defaults, agents }) =>
      set({
        providers: providers.map((provider) => ({
          ...provider,
          models: provider.models.map((model) => ({ ...model })),
        })),
        defaults: { ...defaults },
        agents,
        fallback: { modelId: pickFallback(providers, defaults), enabled: true },
        status: 'ready',
      }),

    setTab: (tab) => set({ tab }),
    select: (selectedId) => set({ selectedId }),
    setAddOpen: (addOpen) => set({ addOpen }),
    openModel: (drawerModelId) => set({ drawerModelId }),

    toggleModel: (modelId) =>
      set((state) => ({
        providers: state.providers.map((provider) => ({
          ...provider,
          models: provider.models.map((model) =>
            model.id === modelId ? { ...model, enabled: !model.enabled } : model,
          ),
        })),
      })),

    setDefault: (role, modelId) =>
      set((state) => ({ defaults: { ...state.defaults, [role]: modelId } })),
    setFallback: (change) => set((state) => ({ fallback: { ...state.fallback, ...change } })),
    setDefaultEffort: (defaultEffort) => set({ defaultEffort }),
    setAuth: (providerId, auth) => patch(providerId, (provider) => ({ ...provider, auth })),
    setBaseUrl: (providerId, baseUrl) =>
      patch(providerId, (provider) => ({ ...provider, baseUrl })),

    saveKey: (providerId, key) =>
      patch(providerId, (provider) => {
        const anyEnabled = provider.models.some((model) => model.enabled);
        return {
          ...provider,
          maskedKey: maskKey(key),
          status: 'connected',
          models: anyEnabled
            ? provider.models
            : provider.models.map((model) => ({ ...model, enabled: true })),
        };
      }),

    remove: (providerId) => {
      if (get().customIds.includes(providerId)) {
        set((state) => ({
          providers: state.providers.filter((provider) => provider.id !== providerId),
          customIds: state.customIds.filter((id) => id !== providerId),
          selectedId: state.selectedId === providerId ? null : state.selectedId,
        }));
        return;
      }
      patch(providerId, (provider) => ({
        ...provider,
        status: 'disconnected',
        maskedKey: undefined,
        plan: undefined,
        usage: [],
        models: provider.models.map((model) => ({ ...model, enabled: false })),
      }));
    },

    addProvider: (input) => {
      if (input.kind === 'catalog' && input.providerId) {
        get().saveKey(input.providerId, input.key ?? '');
        set({ selectedId: input.providerId });
        return input.providerId;
      }
      customCounter += 1;
      const id = `custom-${customCounter}`;
      const local = input.kind === 'local';
      const provider: Provider = {
        id,
        brand: 'custom',
        name: input.name,
        description: '',
        status: 'connected',
        auth: local ? 'local' : 'api-key',
        maskedKey: input.key ? maskKey(input.key) : undefined,
        baseUrl: input.baseUrl,
        usage: [],
        models: [],
        credentials: [],
        usageState: 'not-applicable',
        enabled: true,
        removable: true,
        maxInFlight: 4,
        maxConcurrentRuns: 4,
      };
      set((state) => ({
        providers: [...state.providers, provider],
        customIds: [...state.customIds, id],
        selectedId: id,
      }));
      return id;
    },

    addLocalModel: (providerId, slug) =>
      patch(providerId, (provider) => ({
        ...provider,
        models: [
          ...provider.models,
          {
            id: `${providerId}:${slug}`,
            providerId,
            name: slug,
            slug,
            contextWindow: 32_000,
            inputPricePerMTok: 0,
            outputPricePerMTok: 0,
            capabilities: ['tools'],
            enabled: true,
            tier: 'local',
            efforts: [],
            available: true,
            profileSource: 'local-server',
            kind: 'chat',
          },
        ],
      })),
  };
});
