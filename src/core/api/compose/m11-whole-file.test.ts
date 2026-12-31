import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { createInProcessClient, openTestCore } from '../testing';
import { defaultRoutes, startFakeProviderServer } from '../../../../test/fake-provider-http';
import { desktopFixture } from './m4-fixture';

/** Work on every page of the database runs away from the Core thread (L02 §5.3, L27 §5.3). */
let t: ReturnType<typeof openTestCore>;
let statements: string[];
beforeEach(() => {
  t = openTestCore();
  statements = [];
  t.core.db.observe({
    elapsed: () => 0,
    statement: (sql: string) => void statements.push(sql),
    transaction: () => undefined,
  });
});
afterEach(() => t.close());

const desktop = desktopFixture(() => startFakeProviderServer([...defaultRoutes]));
const user = () => createInProcessClient(t.core, 'local-desktop');
const onCore = (what: RegExp) => statements.filter((sql) => what.test(sql));

async function done(jobId: string) {
  const status = t.core.db.conn.prepare('select status from jobs where id = ?').pluck();
  await expect
    .poll(
      () => {
        t.clock.advance(0);
        return status.get(jobId);
      },
      { timeout: 20_000 },
    )
    .toBe('done');
}

it('L02 §5.3: a backup is written by a reader thread and is announced', async () => {
  const { jobId } = (await user().storage.backup({})).value;
  await done(jobId);
  const { items } = await user().storage.listBackups({});
  expect(items.map((item) => item.kind)).toContain('manual');
  expect(onCore(/^insert into events/i)).not.toEqual([]);
  expect(onCore(/vacuum/i)).toEqual([]);
});

it('L02 §5.9: both integrity checks run in a reader thread', async () => {
  for (const full of [false, true]) {
    await done((await user().storage.checkIntegrity({ full })).value.jobId);
  }
  expect(onCore(/quick_check|integrity_check|foreign_key_check/i)).toEqual([]);
});

it('L02 §5.10: the copy of an export is made and packed in a reader thread', async () => {
  const desk = await desktop();
  const path = join(desk.home, 'move.zip');
  desk.dialogs.save = path;
  desk.dialogs.confirmed = true;
  const seen: string[] = [];
  desk.core.db.observe({
    elapsed: () => 0,
    statement: (sql: string) => void seen.push(sql),
    transaction: () => undefined,
  });
  const { value } = await desk.client.storage.export({
    destination: { pick: true },
    includeWorkspaceFiles: false,
  });
  await desk.waitForJob(value.jobId);
  expect(existsSync(path)).toBe(true);
  expect(seen.length).toBeGreaterThan(0);
  expect(seen.filter((sql) => /vacuum/i.test(sql))).toEqual([]);
});
