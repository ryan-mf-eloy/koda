import { expect, it, onTestFinished } from 'vitest';
import { migratedTestDb, seedToolRun } from '../../db/testing';
import { createInbox } from '../../inbox';
import { externalRuntimeNotice } from './m6-runtime-notices';

it('L05 AC 39, L25 AC 38: refused external instructions create one unread notice per agent, runtime and target', () => {
  const t = migratedTestDb();
  onTestFinished(() => t.close());
  const { agentId } = seedToolRun(t);
  const inbox = createInbox({ ...t, bus: { emit: () => {} } });
  onTestFinished(() => inbox.stop());
  const denied = { agentId, runtime: 'codex', target: 'local' } as const;
  for (let i = 0; i < 3; i++) t.db.write((tx) => externalRuntimeNotice(tx, inbox, denied));
  t.db.write((tx) => externalRuntimeNotice(tx, inbox, { ...denied, runtime: 'native' }));
  expect(inbox.list({ filter: 'all' }).items).toMatchObject([
    {
      variant: 'external-runtime',
      count: 3,
      href: '/agents/' + agentId + '?dialog=audience',
    },
  ]);
  t.db.write((tx) => externalRuntimeNotice(tx, inbox, { ...denied, runtime: 'acp' }));
  expect(inbox.list({ filter: 'all' }).items).toHaveLength(2);
});
