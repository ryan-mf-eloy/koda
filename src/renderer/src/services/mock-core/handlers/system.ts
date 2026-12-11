import { CONTRACT_VERSION } from '@koda/contracts/version';
import { mockCapabilities } from '../implemented';
import { fail, mockUlid, optionalKey, result, str } from '../kernel';
import type { MockContext, MockHandlers } from './types';
import { agentPage, conversationPage } from './lists';
import { onboardingStatus, settingsAll } from './settings';

/** What the mock reports as its version: honest about being the mock. */
export const MOCK_CORE_VERSION = '0.0.0-mock';

/** The mock's identity: one instance per page load, one data epoch (it has no restore). */
export interface MockIdentity {
  instanceId: string;
  dataEpoch: string;
}

export function newIdentity(seed: number): MockIdentity {
  return { instanceId: `mock-${mockUlid(seed)}`, dataEpoch: `epoch-${mockUlid(seed)}` };
}

function hello(ctx: MockContext, identity: MockIdentity) {
  return {
    contractVersion: CONTRACT_VERSION,
    coreVersion: MOCK_CORE_VERSION,
    buildId: 'mock',
    instanceId: identity.instanceId,
    dataEpoch: identity.dataEpoch,
    coreEpoch: 0,
    changeSeqHead: ctx.kernel.head,
    capabilities: mockCapabilities(),
    safeMode: false,
    principal: 'local-desktop',
  };
}

function after(input: Record<string, unknown>): number {
  const value = input.after;
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
    fail('rpc.invalid_input', 'after must be a non-negative integer');
  }
  return value;
}

export function systemHandlers(identity: MockIdentity): MockHandlers {
  return {
    'system.ping': (input, ctx) => ({
      ok: true,
      ...(typeof input.nonce === 'string' ? { nonce: input.nonce } : {}),
      at: ctx.kernel.iso(),
    }),
    'system.hello': (_input, ctx) => hello(ctx, identity),
    'system.boot': (_input, ctx) => ({
      hello: hello(ctx, identity),
      settings: settingsAll(ctx),
      onboarding: onboardingStatus(ctx),
      profile: ctx.state.profile,
      sidebar: { agents: agentPage(ctx, {}), conversations: conversationPage(ctx, {}) },
      status: null,
    }),
    'system.health': (_input, ctx) => ({
      state: 'ready',
      uptimeMs: Math.max(0, ctx.kernel.now() - ctx.kernel.startedAt),
      eventLoopLagMs: 0,
      dbWriterQueue: 0,
      activeStreams: ctx.feed.activeStreams,
    }),
    'system.activity': () => ({
      runningRuns: 0,
      waitingRuns: 0,
      queuedRuns: 0,
      heldRuns: 0,
      activeTerminals: 0,
      activeComputerUse: false,
      keepAwake: false,
    }),
    'system.v1.version': () => ({
      coreVersion: MOCK_CORE_VERSION,
      contractVersion: CONTRACT_VERSION,
      buildId: 'mock',
      platform: 'web',
      arch: 'unknown',
    }),
    'system.v1.metrics': (_input, ctx) => ({
      uptimeMs: Math.max(0, ctx.kernel.now() - ctx.kernel.startedAt),
      rssBytes: 0,
      cpuPercent: 0,
      eventLoopLagMs: 0,
      runningRuns: 0,
      diskFreeBytes: 0,
    }),
    'feed.changes': (input, ctx) => {
      const topics = Array.isArray(input.topics)
        ? input.topics.filter((t) => typeof t === 'string')
        : undefined;
      return ctx.feed.changes(
        {
          after: after(input),
          ...(topics ? { topics } : {}),
          ...(typeof input.streamId === 'string' ? { streamId: input.streamId } : {}),
        },
        ctx.signal,
      );
    },
    'streams.ack': (input, ctx) =>
      ctx.kernel.once(optionalKey(input), 'streams.ack', () => {
        ctx.feed.ack(str(input, 'streamId'), input.cursor);
        return result({ ok: true }, ctx.kernel.head);
      }),
    'streams.cancel': (input, ctx) =>
      ctx.kernel.once(optionalKey(input), 'streams.cancel', () => {
        ctx.feed.cancel(str(input, 'streamId'));
        return result({ ok: true }, ctx.kernel.head);
      }),
    'vault.status': () => ({
      state: 'unlocked',
      method: 'safe-storage',
      backend: 'mock',
      recoverySet: false,
      keyCreatedAt: null,
    }),
  };
}
