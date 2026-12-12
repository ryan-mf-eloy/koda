import { KodaError } from '@koda/contracts/errors';
import type { KodaClient } from '@koda/contracts/rpc';
import { mockServices } from '../mock';
import type { KodaTarget } from '../target';
import type { KodaServices } from '../types';
import type { Translate } from '../views/agents';
import { toMessageView, toSlashCommandView } from '../views/chat';
import { toLegacyStatus } from '../views/status';
import { coreEntityId } from './fixture-ids';

/** `common.coming_soon` marker: the detail every unavailable legacy method rejects with. */
export const LEGACY_UNAVAILABLE = 'legacy-unavailable';

/** True for the rejection of a legacy method that has no Core procedure yet. */
export function isLegacyUnavailable(error: unknown): boolean {
  return error instanceof KodaError && error.detail === LEGACY_UNAVAILABLE;
}

const unavailable = () => new KodaError('rpc.not_found', { detail: LEGACY_UNAVAILABLE });

function unavailableServices(): KodaServices {
  const reject = () => Promise.reject(unavailable());
  const group = (methods: object) =>
    Object.fromEntries(Object.keys(methods).map((name) => [name, reject]));
  return Object.fromEntries(
    Object.entries(mockServices).map(([name, methods]) => [name, group(methods as object)]),
  ) as unknown as KodaServices;
}

/**
 * The legacy `KodaServices` per target (L30 §5.3): the web build keeps the fixtures until each
 * feature moves to `useQuery`; the desktop and the PWA serve no fixture, so every legacy method
 * rejects `rpc.not_found` (detail `legacy-unavailable`) and screens show "Coming soon". The app
 * still exports `mockServices` as `services` until R2 migrates the stores (M1 plan §3).
 */
export function legacyServices(
  target: KodaTarget,
  client?: KodaClient,
  translate: Translate = () => '',
): KodaServices {
  const base = target === 'web' ? mockServices : unavailableServices();
  return client ? routedServices(base, client, translate) : base;
}

/** A procedure the Core does not serve yet (`rpc.not_found`) reads as the legacy "Coming soon". */
function routed<T>(call: Promise<T>): Promise<T> {
  return call.catch((error: unknown) => {
    if (error instanceof KodaError && error.code === 'rpc.not_found') throw unavailable();
    throw error;
  });
}

/**
 * M3 (L30 §5.3): `chat.messages`, `chat.slashCommands` and `session.status` read the new
 * procedures through the active transport (the mock Core on the web, the Core elsewhere) and map
 * them to the legacy views; `agents.activityScript` is gone (the simulator lives in the mock
 * Core). Every other method keeps its per-target behaviour.
 */
function routedServices(
  base: KodaServices,
  client: KodaClient,
  translate: Translate,
): KodaServices {
  return {
    ...base,
    session: {
      ...base.session,
      status: () =>
        routed(client.status.snapshot({})).then((entity) => {
          const view = toLegacyStatus(entity);
          if (!view) throw unavailable();
          return view;
        }),
    },
    agents: { ...base.agents, activityScript: () => Promise.reject(unavailable()) },
    chat: {
      ...base.chat,
      messages: async (conversationId) => {
        const id = coreEntityId('cnv', conversationId) as `cnv_${string}`;
        const page = await routed(client.messages.list({ conversationId: id, limit: 100 }));
        return page.items.map((item) => toMessageView(item, translate));
      },
      slashCommands: (conversationId) =>
        conversationId === undefined
          ? base.chat.slashCommands()
          : routed(
              client.chat.slashCommands({
                conversationId: coreEntityId('cnv', conversationId) as `cnv_${string}`,
              }),
            ).then((commands) => commands.map(toSlashCommandView)),
    },
  };
}
