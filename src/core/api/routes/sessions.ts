import { notImplemented, type Implementer } from './shared';

/**
 * Package S (L06 M3): `messages.*`, `sessions.*`, `runs.*`, `queue.continue` and the M3
 * conversation commands (`fork`, `switchModel`, `export`), served by `core/engine`. Frozen as
 * `rpc.not_found` stubs (m3-team-brief): package S adds its `SessionsFacade`, the `ModuleFacades`
 * entry in `router.ts` and replaces each `notImplemented` with the real handler.
 */
export function sessionsRoutes(os: Implementer) {
  return {
    messages: {
      list: os.messages.list.handler(notImplemented('messages.list')),
      around: os.messages.around.handler(notImplemented('messages.around')),
      search: os.messages.search.handler(notImplemented('messages.search')),
      versions: os.messages.versions.handler(notImplemented('messages.versions')),
      react: os.messages.react.handler(notImplemented('messages.react')),
      delete: os.messages.delete.handler(notImplemented('messages.delete')),
    },
    sessions: {
      list: os.sessions.list.handler(notImplemented('sessions.list')),
      send: os.sessions.send.handler(notImplemented('sessions.send')),
      clear: os.sessions.clear.handler(notImplemented('sessions.clear')),
      rewind: os.sessions.rewind.handler(notImplemented('sessions.rewind')),
      rebuildProjection: os.sessions.rebuildProjection.handler(
        notImplemented('sessions.rebuildProjection'),
      ),
      events: os.sessions.events.handler(notImplemented('sessions.events')),
    },
    runs: {
      get: os.runs.get.handler(notImplemented('runs.get')),
      listActive: os.runs.listActive.handler(notImplemented('runs.listActive')),
      liveFacts: os.runs.liveFacts.handler(notImplemented('runs.liveFacts')),
      stop: os.runs.stop.handler(notImplemented('runs.stop')),
      pause: os.runs.pause.handler(notImplemented('runs.pause')),
      resume: os.runs.resume.handler(notImplemented('runs.resume')),
      promote: os.runs.promote.handler(notImplemented('runs.promote')),
      removeQueued: os.runs.removeQueued.handler(notImplemented('runs.removeQueued')),
      retry: os.runs.retry.handler(notImplemented('runs.retry')),
    },
    queue: {
      continue: os.queue.continue.handler(notImplemented('queue.continue')),
    },
    /** Merged into `conversations` by `router.ts`. */
    conversations: {
      fork: os.conversations.fork.handler(notImplemented('conversations.fork')),
      switchModel: os.conversations.switchModel.handler(
        notImplemented('conversations.switchModel'),
      ),
      export: os.conversations.export.handler(notImplemented('conversations.export')),
    },
  };
}
