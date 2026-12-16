import { it, expect } from 'vitest';
import { migratedTestDb } from '../../db/testing';
import { activity } from './activity';

it('L16 AC 13: calls record pending and outcome without arguments, retain 500 per account and page ties', async () => {
  const t = migratedTestDb();
  try {
    const accountId = t.ids.next('acc');
    t.db.write(({ conn }) =>
      conn
        .prepare(
          "INSERT INTO integration_accounts(id,integration_id,external_id,name,handle,auth_method,connected_at) VALUES (?,'github','1','n','h','cli',0)",
        )
        .run(accountId),
    );
    const history = activity(t);
    const input = {
      accountId,
      integrationId: 'github',
      tool: 'pulls.get',
      args: { secret: 'fixture-only' },
    };
    const list = () => history.list(input);
    await history.withActivity(input, async () => expect(list().items[0]?.result).toBe('pending'));
    expect(list().items[0]?.result).toBe('success');
    await expect(
      history.withActivity(input, async () => Promise.reject('fixture-only')),
    ).rejects.toBe('fixture-only');
    expect(list().items[0]?.result).toBe('failure');
    expect(
      JSON.stringify(t.db.conn.prepare('SELECT * FROM integration_activity').all()),
    ).not.toContain('fixture-only');
    t.db.write((tx) => {
      for (let i = 0; i < 505; i++) history.system(tx, input, 'connected', 'success');
    });
    expect(t.db.conn.prepare('SELECT count(*) FROM integration_activity').pluck().get()).toBe(500);
    const first = list();
    expect(first.items).toHaveLength(5);
    const second = history.list({ ...input, cursor: first.nextCursor ?? '', limit: 50 });
    expect(new Set([...first.items, ...second.items].map((x) => x.id)).size).toBe(55);
    t.clock.advance(91 * 86400000);
    history.prune();
    expect(list().items).toHaveLength(0);
  } finally {
    t.close();
  }
});
