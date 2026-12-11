import type { KodaClient } from '@koda/contracts/rpc';
import {
  Emitter,
  realTimers,
  type LinkEvent,
  type Timers,
  type Transport,
} from '../transport/types';
import { createMockClient } from './client';
import { MockFeed } from './feed';
import { agentCreateHandlers } from './handlers/agent-create';
import { agentHistoryHandlers } from './handlers/agent-history';
import { agentTemplateHandlers } from './handlers/agent-templates';
import { agentHandlers } from './handlers/agents';
import { appHandlers } from './handlers/app';
import { conversationHandlers } from './handlers/conversations';
import { searchHandlers } from './handlers/search';
import { settingsHandlers } from './handlers/settings';
import { onboardingTeamHandlers } from './handlers/onboarding-team';
import { providerConnectionHandlers } from './handlers/providers';
import { providerModelHandlers } from './handlers/providers-models';
import { providerTestHandlers } from './handlers/providers-test';
import { secretHandlers } from './handlers/secrets';
import { secretRevealHandlers } from './handlers/secrets-reveal';
import { shortcutHandlers } from './handlers/shortcuts';
import { vaultHandlers } from './handlers/vault';
import { newIdentity, systemHandlers, type MockIdentity } from './handlers/system';
import type { MockHandlers } from './handlers/types';
import { MockKernel } from './kernel';
import { parseMockParams, type MockParams } from './params';
import { buildSeed } from './seed';
import { MockState } from './state';

export { MOCK_IMPLEMENTED, MOCK_PATHS, mockCapabilities, type MockPath } from './implemented';
export { fixtureId, mockUlid, MockKernel, type MockChange } from './kernel';
export { MOCK_FEED_LIMITS, type MockFeedFrame } from './feed';
export {
  MOCK_SETTING_DEFAULTS,
  MOCK_SETTINGS_ENV,
  MOCK_SETTINGS_REGISTRY_VERSION,
} from './settings-defaults';
export { parseMockParams, type MockParams } from './params';
export { MOCK_CORE_VERSION } from './handlers/system';

/**
 * Marker string of the mock Core. The bundle check (L30 §10 criterion 1) greps the desktop and PWA
 * bundles for it: finding it means the mock leaked out of the web build.
 */
export const KODA_MOCK_CORE_SENTINEL = 'KODA_MOCK_CORE_SENTINEL:7c1e0d3a';

/** Kept reachable so the bundler cannot drop the sentinel from a bundle that has the mock. */
export const mockCoreMarker = { sentinel: KODA_MOCK_CORE_SENTINEL } as const;

export interface MockCoreOptions {
  params?: URLSearchParams | MockParams;
  timers?: Timers;
  /** Distinguishes two mocks in one test (instanceId, dataEpoch). */
  instance?: number;
  onCall?: (path: string, input: unknown) => void;
}

export interface MockCore {
  client: KodaClient;
  kernel: MockKernel;
  state: MockState;
  feed: MockFeed;
  params: MockParams;
  identity: MockIdentity;
  /** `KODA_MOCK_CORE_SENTINEL`: held by every mock Core, so a bundle with the mock has the string. */
  sentinel: string;
}

/** One in-memory Core implementing `MOCK_IMPLEMENTED` (L30 §5.2). */
export function createMockCore(options: MockCoreOptions = {}): MockCore {
  const params =
    options.params instanceof URLSearchParams
      ? parseMockParams(options.params)
      : (options.params ?? parseMockParams(new URLSearchParams()));
  const timers = options.timers ?? realTimers;
  const kernel = new MockKernel(timers, params.live);
  const state = new MockState(kernel, buildSeed(params.seed));
  if (params.theme) state.settings.set('theme', params.theme);
  if (params.locale) state.settings.set('locale', params.locale);
  if (params.vault) state.vault = { state: params.vault, method: null };
  const feed = new MockFeed(kernel);
  const identity = newIdentity(options.instance ?? 1);
  const handlers: MockHandlers = {
    ...systemHandlers(identity),
    ...settingsHandlers,
    ...shortcutHandlers,
    ...searchHandlers,
    ...vaultHandlers,
    ...agentHandlers,
    ...agentCreateHandlers,
    ...agentHistoryHandlers,
    ...agentTemplateHandlers,
    ...appHandlers,
    ...onboardingTeamHandlers,
    ...conversationHandlers,
    ...secretHandlers,
    ...secretRevealHandlers,
    ...providerConnectionHandlers,
    ...providerTestHandlers,
    ...providerModelHandlers,
  };
  const client = createMockClient({
    handlers,
    context: { kernel, state, feed },
    timers,
    latencyMs: params.latencyMs,
    failPaths: params.failPaths,
    ...(options.onCall ? { onCall: options.onCall } : {}),
  });
  return { client, kernel, state, feed, params, identity, sentinel: mockCoreMarker.sentinel };
}

/**
 * The web target's transport (L30 §5.1): always open, except under `?fail=core`, which keeps the
 * connection `reconnecting` for the banner e2e.
 */
export function createMockTransport(options: MockCoreOptions = {}): Transport & { core: MockCore } {
  const core = createMockCore(options);
  const events = new Emitter<LinkEvent>();
  const open = !core.params.failCore;
  return {
    kind: 'mock',
    client: core.client,
    core,
    onLink: (listener) => {
      const off = events.on(listener);
      // `?fail=core`: report the link as down, so the connection sits in `reconnecting`.
      if (!open) queueMicrotask(() => listener({ type: 'close' }));
      return off;
    },
    isOpen: () => open,
    reconnect: () => undefined,
    dispose: () => undefined,
  };
}
