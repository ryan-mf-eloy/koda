import { notImplemented, type Implementer } from './shared';

/**
 * Package P6 (L25, M1): `search.*` and the `inbox.*` shell. `undefined` until the modules land.
 */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- P6 adds the members its handlers call.
export interface SearchFacade {}

export function searchRoutes(os: Implementer, search: SearchFacade | undefined) {
  void search; // unused until the stubs below are replaced
  return {
    search: {
      query: os.search.query.handler(notImplemented('search.query')),
      rebuild: os.search.rebuild.handler(notImplemented('search.rebuild')),
    },
    inbox: {
      list: os.inbox.list.handler(notImplemented('inbox.list')),
      counts: os.inbox.counts.handler(notImplemented('inbox.counts')),
      latest: os.inbox.latest.handler(notImplemented('inbox.latest')),
      markRead: os.inbox.markRead.handler(notImplemented('inbox.markRead')),
      markAllRead: os.inbox.markAllRead.handler(notImplemented('inbox.markAllRead')),
      snooze: os.inbox.snooze.handler(notImplemented('inbox.snooze')),
      unsnooze: os.inbox.unsnooze.handler(notImplemented('inbox.unsnooze')),
    },
  };
}
