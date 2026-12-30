import { afterEach, beforeEach, expect, it } from 'vitest';
import { createEventCursors, createEventStore, type JsonValue } from '../../db';
import { migratedTestDb, type MigratedTestDb } from '../../db/testing';
import { createNeedsYou, type NeedsYouService } from '../needs-you';
import { fakeSources, nid, type FakeSources } from '../needs-you/testing';
import type { InboxService } from '../ports';
import { createInbox } from '../service';

const HOST = nid('hst', 1);

let t: MigratedTestDb;
let sources: FakeSources;
let inbox: InboxService;
let consumers: NeedsYouService;

beforeEach(() => {
  t = migratedTestDb();
  sources = fakeSources();
  inbox = createInbox({ ...t, bus: { emit: () => {} } });
  inbox.attachNeedsYou();
  consumers = createNeedsYou({
    ...t,
    cursors: createEventCursors(t),
    inbox,
    sources,
    bus: { emit: () => {} },
    warn: (message, fields) => expect.fail(`${message} ${JSON.stringify(fields)}`),
    onFeedAppended: (handler) => t.bus.on('feed.appended', () => handler()),
  });
  consumers.start();
});
afterEach(() => {
  consumers.stop();
  inbox.stop();
  t.close();
});

function record(name: string, payload: Record<string, JsonValue> = {}): void {
  const events = createEventStore(t);
  t.db.write((tx) => {
    events.append(tx, { name, principal: 'system', payload: { hostId: HOST, ...payload } });
    t.feed.append(tx, [{ topic: 'hosts', entityId: HOST, op: 'upsert' }]);
  });
}
const items = () =>
  inbox
    .list({ filter: 'all', showRead: true })
    .items.map(({ kind, title, href, read, count }) => ({ kind, title, href, read, count }));

const offline = {
  kind: 'failed',
  title: { key: 'inbox.host_offline', params: { host: 'mac-mini' } },
  href: '/code',
};

it('L25 §5.2: a lost host is one item until it is back', () => {
  record('host.disconnected', { reason: 'lost' });
  record('host.disconnected', { reason: 'lost' });
  expect(items()).toEqual([expect.objectContaining({ ...offline, read: false, count: 2 })]);
  record('host.connected');
  expect(items()).toEqual([expect.objectContaining({ ...offline, read: true })]);
});

it('L25 §5.2: a host that Koda or the user let go asks for nothing', () => {
  for (const reason of ['unused', 'edited', 'disconnect', 'shutdown'])
    record('host.disconnected', { reason });
  sources.host = () => ({ name: 'mac-mini', archived: true, cleanupPending: true });
  record('host.disconnected', { reason: 'lost' });
  sources.host = () => undefined;
  record('host.key_mismatch');
  expect(items()).toEqual([]);
});

it('L25 §5.2: another key takes the place of the item about the same host', () => {
  record('host.key_mismatch');
  expect(items()).toMatchObject([
    { kind: 'failed', title: { key: 'inbox.host_key_mismatch' }, href: '/code', read: false },
  ]);
});

it('L25 §5.2: what Koda left on an archived host stays until it is gone', () => {
  record('host.archived', { cleanup: 'done' });
  expect(items()).toEqual([]);
  const left = (cleanupPending: boolean) => {
    sources.host = () => ({ name: 'mac-mini', archived: true, cleanupPending });
  };
  left(true);
  record('host.archived', { cleanup: 'pending' });
  record('host.connected');
  expect(items()).toMatchObject([
    {
      kind: 'notice',
      title: { key: 'inbox.host_cleanup_owed' },
      href: '/settings/hosts',
      read: false,
    },
  ]);
  left(false);
  record('host.connected');
  expect(items()).toMatchObject([{ read: true }]);
});

it('L25 §5.2: what a host used against its run is one item for each host', () => {
  const flagged = (reason: string) =>
    record('usage.mirror_flagged', { runId: nid('run', 1), usageEventId: nid('use', 1), reason });
  flagged('model_not_in_bundle');
  const item = { kind: 'failed', href: '/reports', read: false };
  const params = { host: 'mac-mini', model: 'Model A' };
  expect(items()).toEqual([
    { ...item, count: 1, title: { key: 'inbox.usage_mirror_flagged.model_not_in_bundle', params } },
  ]);
  flagged('cost_mismatch');
  expect(items()).toEqual([
    { ...item, count: 2, title: { key: 'inbox.usage_mirror_flagged.cost_mismatch', params } },
  ]);
  sources.usedModel = () => undefined;
  flagged('model_not_in_bundle');
  expect(items()).toMatchObject([{ count: 2 }]);
});
