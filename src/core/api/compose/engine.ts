import { createConversations, emptyAgentDirectory, noJobs } from '../../engine';
import type { ConversationsModule } from '../../engine';
import { createInbox } from '../../inbox';
import { createSearch } from '../../search';
import type { Kernel } from './types';

/** Step 5 of the M1 breakdown §2.5 (L06 M1): conversations. */
export function buildConversations(k: Kernel): ConversationsModule {
  return createConversations({
    db: k.db,
    feed: k.feed,
    events: k.events,
    clock: k.clock,
    ids: k.ids,
    directory: emptyAgentDirectory, // P4: the agents module's `AgentDirectory`
    jobs: noJobs, // P3: the durable `jobs` queue
    bus: { emit: (name, payload) => k.bus.emit(name, payload) },
  });
}

/** Step 6 of the M1 breakdown §2.5 (L25 M1): quick search and the inbox shell. */
export function buildSearch(k: Kernel, engine: ConversationsModule) {
  const search = createSearch({
    db: k.db,
    feed: k.feed,
    meta: k.meta,
    clock: k.clock,
    logger: k.logger,
    onFeedAppended: (handler) => k.bus.on('feed.appended', handler),
  });
  search.register(engine.searchSource); // P4 registers the agents source here too
  search.start();
  const inbox = createInbox({ db: k.db, feed: k.feed, clock: k.clock, ids: k.ids, bus: k.bus });
  inbox.start();
  k.bus.on('core.stopping', () => {
    search.stop();
    inbox.stop();
  });
  return { search, inbox };
}
