import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDomainBus } from '../kernel';
import { createEventStore } from './events';
import { publishEvent } from './publish-event';
import { migratedTestDb } from './testing';

function setup() {
  const db = migratedTestDb();
  const events = createEventStore(db);
  const domainBus = createDomainBus();
  const deps = { events, domainBus };
  const skillId = db.ids.next('skl');
  const agentId = db.ids.next('agt');
  const authored = { skillId, agentId, version: 1, author: 'agent' } as const;
  const edited = { ...authored, author: 'user' } as const;
  const rows = () =>
    db.db.conn.prepare("SELECT name,payload FROM events WHERE name LIKE 'skill.%'").all();
  return { ...db, deps, authored, edited, rows };
}

describe('L18 §2.6 transaction delivery', () => {
  let t: ReturnType<typeof setup>;
  beforeEach(() => {
    t = setup();
  });
  afterEach(() => t.close());
  it.each(['skill.created', 'skill.revised'] as const)(
    'stores %s only for an agent author',
    (name) => {
      const subscriber = vi.fn();
      t.deps.domainBus.on(name, subscriber);
      t.db.write((tx) => {
        publishEvent(t.deps, tx, name, 'local-desktop', t.authored);
        publishEvent(t.deps, tx, name, 'local-desktop', t.edited);
        expect(subscriber).not.toHaveBeenCalled();
      });
      expect(subscriber).toHaveBeenCalledExactlyOnceWith(t.edited);
      expect(t.rows()).toMatchObject([
        { name, payload: expect.stringContaining('"author":"agent"') },
      ]);
      expect(() => t.deps.domainBus.emit(name, t.authored)).toThrow();
      expect(subscriber).toHaveBeenCalledTimes(1);
    },
  );
  it('rolls back both paths on an unexpected payload without disclosing the field value', () => {
    const subscriber = vi.fn();
    t.deps.domainBus.on('skill.created', subscriber);
    const wrong = { ...t.authored, comment: 'private body' };
    expect(() =>
      t.db.write((tx) => {
        publishEvent(t.deps, tx, 'skill.created', 'local-desktop', t.edited);
        publishEvent(t.deps, tx, 'skill.created', 'local-desktop', t.authored);
        publishEvent(t.deps, tx, 'skill.created', 'local-desktop', wrong);
      }),
    ).toThrow(
      expect.objectContaining({
        code: 'core.internal',
        detail: 'invalid skill.created payload',
      }),
    );
    expect(t.rows()).toHaveLength(0);
    expect(subscriber).not.toHaveBeenCalled();
  });
});
