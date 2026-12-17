import {
  closeSync,
  openSync,
  writeSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { expect, it, onTestFinished } from 'vitest';
import { migratedTestDb, seedToolRun } from '../db/testing';
import { KodaError } from '../kernel';
import { createLibrary } from './library';
import { createMaterializer } from './materialize';
import { fixture, form, local } from './testing';

async function setup() {
  const t = migratedTestDb();
  const f = fixture(t);
  onTestFinished(() => f.close());
  const { agentId, sessionId } = seedToolRun(t);
  const root = join(f.out.path, 'work');
  mkdirSync(root);
  f.sessions.set(sessionId, { root, runtime: 'codex' });
  const family = join(root, '.agents', 'skills');
  const dir = join(family, 'koda-plan');
  const spec = join(dir, 'SKILL.md');
  const lib = createLibrary(f.deps);
  const cli = createMaterializer(lib);
  const skill = (await lib.service.create({ form: form('plan', agentId) }, local)).value;
  const lease = await cli.materialize(agentId, sessionId);
  expect(existsSync(spec)).toBe(true);
  return { t, f, root, dir, spec, family, skill, lease, cli, lib };
}

it('L12 AC 16: a byte-identical user replacement is not an owned folder on release or boot', async () => {
  const { dir, spec, lease, cli } = await setup();
  const before = readFileSync(spec);
  renameSync(dir, dir + '.original');
  mkdirSync(dir);
  writeFileSync(spec, before);
  await lease.release();
  await cli.recover();
  expect(existsSync(spec)).toBe(true);
  expect(readFileSync(spec)).toEqual(before);
});
it('L12 AC 16: a removed receipt cannot be used for recovery', async () => {
  const { t, dir, lib } = await setup();
  t.db.conn.prepare('update skill_materializations set proof=null').run();
  await createMaterializer(lib).recover();
  expect(existsSync(dir)).toBe(true);
});
it('L12 AC 11: a tampered external receipt fails before adoption', async () => {
  const { t, spec, lease, cli, skill, family } = await setup();
  writeFileSync(spec, readFileSync(spec, 'utf8') + 'Changed.');
  await lease.beforeTurn();
  expect(t.db.conn.prepare('update skill_external_edits set proof=?').run('copied').changes).toBe(
    1,
  );
  await expect(
    cli.resolveExternalEdit({ root: family, skillId: skill.id, accept: true }, local),
  ).rejects.toMatchObject({ code: 'guardrail.denied' });
  await lease.release();
});
it('L12 §6: a failed seal leaves no published copy and no checkout record', async () => {
  const { t, f, dir, lease, cli, skill } = await setup();
  await lease.release();
  if (!f.deps.cli?.ownership || !skill.agentId) throw new Error('Missing owner');
  f.deps.cli.ownership.issue = () => {
    throw new KodaError('vault.locked');
  };
  const session = Array.from(f.sessions.keys())[0]!;
  const next = await cli.materialize(skill.agentId, session);
  expect(existsSync(dir)).toBe(false);
  expect(t.db.conn.prepare('select * from skill_materializations').all()).toEqual([]);
  expect(f.warnings).toContain(session);
  await next.release();
});

it('L12 AC 17: same-size bytes changed after inspection survive the retirement step', async () => {
  const { f, lease, spec, t } = await setup();
  const original = readFileSync(spec, 'utf8');
  const replacement = original.slice(0, -1) + '!';
  const issuer = f.deps.cli?.ownership;
  if (!issuer) throw new Error('Missing test authority');
  const accept = issuer.accepts;
  let checks = 0;
  issuer.accepts = (...args) => {
    if (++checks === 3) writeFileSync(spec, replacement);
    return accept(...args);
  };
  await lease.release();
  expect(checks).toBeGreaterThanOrEqual(3);
  const preserved = t.db.conn.prepare('select dir from skill_external_edits').pluck().get();
  expect(preserved).toBeTypeOf('string');
  expect(readFileSync(join(String(preserved), 'SKILL.md'), 'utf8')).toBe(replacement);
});

it.each([2, 3])(
  'L12 AC 17: an existing writer can change the hidden checkout during retirement at check %i',
  async (checkpoint) => {
    const { f, lease, spec, t } = await setup();
    const replacement = Buffer.from(readFileSync(spec, 'utf8').slice(0, -1) + '!');
    const issuer = f.deps.cli?.ownership;
    if (!issuer) throw new Error('Missing test authority');
    const accept = issuer.accepts;
    const writer = openSync(spec, 'r+');
    let hiddenChecks = 0;
    try {
      issuer.accepts = (...args) => {
        // The writer opened the published path. Its handle survives the rename and archive read.
        if (!existsSync(spec) && ++hiddenChecks === checkpoint)
          writeSync(writer, replacement, 0, replacement.length, 0);
        return accept(...args);
      };
      await lease.release();
    } finally {
      closeSync(writer);
    }
    expect(hiddenChecks).toBeGreaterThanOrEqual(checkpoint);
    const preserved = t.db.conn.prepare('select dir from skill_external_edits').pluck().get();
    expect(preserved).toBeTypeOf('string');
    expect(readFileSync(join(String(preserved), 'SKILL.md'))).toEqual(replacement);
  },
);
