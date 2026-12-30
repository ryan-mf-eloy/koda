import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { expect } from 'vitest';
import type { PolicySnapshotV1 } from '@koda/contracts/link/policy';
import type { RunBundleV1 } from '@koda/contracts/link/run-bundle';
import { canonicalJson, createIdGenerator } from '../../kernel';
import { autonomyOf, reconciledOf } from '../compose';
import { createAutomationRow, createInstallRow } from './m10-autonomy-rows-fixture';
import { type mirrorPair, said } from './m10-mirror-fixture';

/**
 * A host that runs an automation on its own. Package E1 installs automations with the reconcile.
 * Until then `install` writes what a reconcile leaves on the host: the template as a file, the
 * automation, and its row of `link_installs`. Everything that happens after that is real.
 */

export type Pair = Awaited<ReturnType<ReturnType<typeof mirrorPair>>>;
export const HOUR = 3_600_000;
export const DAY = 24 * HOUR;

export interface Installed {
  id: string;
  installId: string;
  template: Omit<RunBundleV1, 'run' | 'session'>;
}

/** A bundle that the desktop built for this agent. */
export async function bundleOf(h: Pair): Promise<RunBundleV1> {
  await h.load([said('Ready')]);
  const conversationId = await h.talk();
  const { runId } = await h.send(conversationId, 'Get ready');
  await h.until(() => h.run(runId)).toMatchObject({ status: 'completed' });
  return JSON.parse(
    h.host
      .prepare('select bundle_json from link_runs where run_id = ?')
      .pluck()
      .get(runId) as string,
  ) as RunBundleV1;
}

export async function install(
  h: Pair,
  options: { cron?: string; bundle?: RunBundleV1; leaseUntil?: number | null; id?: string } = {},
): Promise<Installed> {
  const { run: _run, session: _session, ...template } = options.bundle ?? (await bundleOf(h));
  const { core, clock } = h.p.host;
  const text = canonicalJson(template);
  const sha256 = createHash('sha256').update(text).digest('hex');
  const ids = createIdGenerator(clock);
  const id = options.id ?? ids.next('aut');
  const installId = ids.next('ses').slice(4);
  const { blobs } = h.p.cores().current(h.p.id)!.call.hostlink;
  const blobId = `blb_${sha256}` as const;
  await blobs.put({ id: blobId, offset: 0, chunk: Buffer.from(text), final: true });
  const now = clock.now();
  core.db.write((tx) => {
    tx.conn
      .prepare(
        'insert into blob_refs (blob_id, owner_kind, owner_id, created_at) values (?, ?, ?, ?)',
      )
      .run(blobId, 'automation', id, now);
    createAutomationRow(tx.conn, {
      ...{ id, agentId: template.agent.id, now, cron: options.cron ?? '0 * * * *' },
    });
    tx.conn
      .prepare(
        `insert into link_installs (install_id, automation_id, generation, desired, rev,
           template_sha256, lease_until, resume_after, applied_at)
         values (?, ?, 1, 'installed', 1, ?, ?, ?, ?)`,
      )
      .run(installId, id, sha256, options.leaseUntil ?? null, now, now);
  });
  reconciledOf(core);
  return { id, installId, template };
}

/** The policy of a desktop that allows exactly what this bundle allowed. */
export function policyOf(bundle: Pick<RunBundleV1, 'agent' | 'guardrails'>, at: number) {
  const { rules, limits, egress, denylistExtra, permissions } = bundle.guardrails;
  const agents = [{ agentId: bundle.agent.id, permissions, grants: [] }];
  return {
    ...{ v: 1, at, killSwitch: false, rules, limits, egress, denylistExtra, agents },
  } as PolicySnapshotV1;
}

/** Hours go by on the host alone. */
export async function pass(h: Pair, ms: number, step = 60_000): Promise<void> {
  for (let left = ms; left > 0; left -= step) {
    h.p.host.clock.advance(Math.min(step, left));
    await new Promise((done) => setImmediate(done));
  }
}

export const firedBy = (h: Pair, automationId: string) =>
  h.host
    .prepare(
      `select a.occurrence_key, a.status, r.status as run, r.hold_reason, l.kind, l.install_id,
         r.id as run_id
         from automation_runs a left join runs r on r.id = a.run_id
         left join link_runs l on l.run_id = r.id
        where a.automation_id = ? order by a.created_at, a.rowid`,
    )
    .all(automationId) as Record<string, string | null>[];

/** Every file of the host's own folder that holds this text. */
export function findIn(folder: string, canary: string): string[] {
  return readdirSync(folder, { recursive: true, encoding: 'utf8' }).filter((name) => {
    const path = join(folder, name);
    return statSync(path).isFile() && readFileSync(path).includes(canary);
  });
}

/** Hours of the host alone, until this many runs of the automation are over. */
export async function fire(h: Pair, automationId: string, runs: number, step = HOUR) {
  const over = () =>
    firedBy(h, automationId).filter(
      ({ status }) => !['queued', 'running', 'skipped'].includes(String(status)),
    );
  while (over().length < runs) {
    const before = over().length;
    await pass(h, step);
    await expect
      .poll(() => (h.p.host.clock.advance(1_000), over().length), { timeout: 8_000 })
      .toBeGreaterThan(before);
  }
  return firedBy(h, automationId);
}

/** Both statements are agreed to, as the dialog sends it. */
export const optIn = (h: Pair, more: object = {}) =>
  h.t.client.hosts.setAutonomy({ id: h.p.id, enabled: true, ackVersion: 1, ...more });

export const alone = (h: Pair) => autonomyOf(h.t.core)!;

/**
 * An automation that the desktop gave to the host: its row here and there, and the credentials
 * that its template names.
 */
export async function give(
  h: Pair,
  options: Parameters<typeof install>[1] & { accountId?: string } = {},
): Promise<Installed> {
  const bundle = options.bundle ?? (await bundleOf(h));
  const one = await install(h, { ...options, bundle });
  const now = h.t.clock.now();
  const { db } = h.t.core;
  db.write((tx) => {
    createAutomationRow(tx.conn, {
      ...{ id: one.id, agentId: bundle.agent.id, now, cron: '0 * * * *', enabled: 0 },
      ...(options.accountId ? { accountId: options.accountId } : {}),
    });
    createInstallRow(tx.conn, {
      ...{ installId: one.installId, automationId: one.id, hostId: h.p.id, now },
    });
    // A grant is not asked for here: the module of integrations sends it by itself.
    const refs = bundle.credentialRefs.filter(({ kind }) => kind !== 'integration');
    const wants = refs.map(({ ref, kind }) => ({
      ...{ ref, kind: kind as 'provider', scope: [one.id] },
    }));
    alone(h).vault.want(tx, h.p.id, wants);
  });
  if (!alone(h).module.isOn(h.p.id)) return one;
  // A policy names the agents of the installs, so a new one is sent before its automation may run.
  alone(h).module.changed();
  const policy = h.host.prepare("select value from autonomy_state where key = 'policy'").pluck();
  await h.until(() => policy.get()).toContain(bundle.agent.id);
  return one;
}

export const indexOf = (h: Pair) =>
  h.t.db
    .prepare('select ref, kind, state, scope_json as scope from host_vault_index order by ref')
    .all() as { ref: string; kind: string; state: string; scope: string }[];

export const vaultOf = (h: Pair) =>
  h.host.prepare('select ref, kind, scope_json as scope from host_vault order by ref').all() as {
    ref: string;
    kind: string;
    scope: string;
  }[];

/** The value that no file of the host may hold: the key that a run of the desktop sent there. */
export const keyOf = (h: Pair) => h.t.providerKey;
