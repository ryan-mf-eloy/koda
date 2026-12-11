import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { migratedTestDb, type MigratedTestDb } from '../db/testing';
import { noDefaultsHooks, providersHarness } from './test-harness';

const LOCAL = { principal: 'local-desktop' as const };

let db: MigratedTestDb;
let h: ReturnType<typeof providersHarness>;
let firsts: string[];

beforeEach(() => {
  db = migratedTestDb();
  firsts = [];
  h = providersHarness(db, {
    defaults: { ...noDefaultsHooks, onFirstConnected: (_tx, id) => firsts.push(id) },
  });
  h.providers.start({ safeMode: false });
});
afterEach(async () => {
  h.providers.stop();
  await h.providers.settled();
  db.close();
});

const f = () => h.providers.facade;
const rowOf = (brand: string) => {
  const row = f()
    .list({}, LOCAL)
    .find((p) => p.brand === brand);
  if (!row) throw new Error(`no ${brand} row`);
  return row.id;
};
const enabled = (id: string) =>
  db.db.conn
    .prepare('select slug from models where connection_id = ? and enabled = 1 order by slug')
    .pluck()
    .all(id);

describe('first connect is the first sync while connected (L04 §5.4 step 4, §5.8)', () => {
  it('a sync of a disconnected Ollama row does not use up the first connect', async () => {
    const id = rowOf('ollama');
    h.net.state.listing = [{ slug: 'llama-a' }, { slug: 'llama-b' }];
    await f().syncModels({ connectionId: id }, LOCAL);
    expect(h.providers.directory.isConnected(id)).toBe(false);
    expect(firsts).toEqual([]);
    expect(enabled(id)).toEqual([]);

    f().addCredential({ connectionId: id, kind: 'local', label: 'This Mac' }, LOCAL);
    await h.providers.settled();
    expect(h.providers.directory.isConnected(id)).toBe(true);
    expect(firsts).toEqual([id]);
    // Local enables all on the first connect, the rows the earlier sync wrote included.
    expect(enabled(id)).toEqual(['llama-a', 'llama-b']);

    await f().syncModels({ connectionId: id }, LOCAL);
    expect(firsts).toEqual([id]);
  });

  it('OpenRouter listed without a key, then keyed: the hook runs once, on connecting', async () => {
    const id = rowOf('openrouter');
    h.net.state.listing = [{ slug: 'fake/model' }];
    await f().syncModels({ connectionId: id }, LOCAL);
    expect(firsts).toEqual([]);
    f().addCredential(
      {
        connectionId: id,
        kind: 'api-key',
        label: 'Main',
        secretFormId: h.vault.form('sk-or-v1-0123456789abcdef'),
      },
      LOCAL,
    );
    await h.providers.settled();
    expect(h.providers.directory.isConnected(id)).toBe(true);
    expect(firsts).toEqual([id]);
  });
});
