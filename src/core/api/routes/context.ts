import { notImplemented, type Implementer } from './shared';

/**
 * Package X (L07 M3): `chat.slashCommands`, served by `core/context`. Frozen as an `rpc.not_found`
 * stub; package X adds its facade and the `ModuleFacades` entry in `router.ts`.
 */
export function contextRoutes(os: Implementer) {
  return {
    chat: {
      slashCommands: os.chat.slashCommands.handler(notImplemented('chat.slashCommands')),
    },
  };
}
