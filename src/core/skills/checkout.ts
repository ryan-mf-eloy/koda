import { lstatSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { KodaError } from '../kernel';
import { editRoot, owned } from './cli-root';
import { checkouts, drop, retake, update, type Checkout } from './cli-store';
import { discard, expected, inspect, publish, stage } from './cli-tree';
import { preserve, type Reader } from './external';
import { read, type Context, type Row } from './records';

export interface Demand {
  row: Row;
  readers: Reader[];
}

export function warn(ctx: Context, readers: Reader[]) {
  ctx.logger.warn('Skill materialization failed.');
  for (const r of readers) ctx.cli?.warn(r.sessionId, 'skills.materialize_failed');
}

async function remove(ctx: Context, old: Checkout, readers: Reader[]) {
  const digest = await inspect(ctx, old);
  if (digest === undefined) {
    ctx.db.write((tx) => drop(tx, old));
    return;
  }
  if (digest !== old.treeHash) {
    preserve(ctx, old, digest, readers);
    return;
  }
  const safe = join(editRoot(ctx, old.root), '.retired-' + ctx.ids.ulid());
  owned(ctx, old.root, old.dir);
  renameSync(old.dir, safe);
  try {
    ctx.db.write((tx) => drop(tx, old));
  } catch (error) {
    if (!lstatSync(old.dir, { throwIfNoEntry: false })) renameSync(safe, old.dir);
    throw error;
  }
  discard(safe);
}

async function install(
  ctx: Context,
  item: Checkout,
  demand: Demand,
  prior: Checkout | undefined,
  readers: Reader[],
) {
  const { row } = demand;
  const prepared = await stage(ctx, item.root, row);
  let installed = false;
  try {
    const live = read(ctx, row.id);
    if (
      live.version !== row.version ||
      live.trusted !== row.trusted ||
      live.agentId !== row.agentId
    )
      throw new KodaError('db.conflict');
    if (prior) await remove(ctx, prior, readers);
    publish(ctx, prepared, item);
    installed = true;
    try {
      update(ctx, item);
    } catch (error) {
      if ((await inspect(ctx, item)) === item.treeHash) discard(item.dir);
      throw error;
    }
  } finally {
    if (!installed) discard(prepared);
  }
}

async function reconcile(
  ctx: Context,
  root: string,
  prior: Checkout | undefined,
  demand: Demand,
  readers: Reader[],
) {
  const { row } = demand;
  const dir = join(root, 'koda-' + row.name);
  const refs = demand.readers.length;
  const item: Checkout = {
    root,
    skillId: row.id,
    dir,
    version: row.version,
    treeHash: expected(row),
    refs,
  };
  if (prior && prior.version === item.version && prior.treeHash === item.treeHash) {
    const digest = await inspect(ctx, prior);
    if (digest === prior.treeHash) {
      retake(ctx, prior, refs);
      return;
    }
  }
  try {
    await install(ctx, item, demand, prior, readers);
  } catch (error) {
    // Never leave stale files in the discovery tree after an untrusted or unreadable revision.
    if (
      prior &&
      checkouts(ctx, root).some((s) => s.skillId === row.id && s.version === prior.version)
    )
      await remove(ctx, prior, readers);
    throw error;
  }
}

async function parallel<T>(items: T[], body: (item: T) => Promise<void>) {
  const workers = Math.min(8, items.length);
  let index = 0;
  async function work() {
    while (index < items.length) {
      const item = items[index++];
      if (item) await body(item);
    }
  }
  await Promise.all(Array.from({ length: workers }, work));
}

function holders(ctx: Context, root: string, prior: Checkout[], requests: Map<string, Demand>) {
  // The first session to start may have acquired this name after another session claimed it.
  const owners = new Map<string, string>();
  for (const entry of prior) {
    const row = requests.get(entry.skillId)?.row;
    if (row && entry.dir === join(root, 'koda-' + row.name)) owners.set(row.name, row.id);
  }
  for (const [id, demand] of requests) {
    const name = demand.row.name;
    const held = owners.get(name);
    if (held && held !== id) {
      warn(ctx, demand.readers);
      requests.delete(id);
    } else owners.set(name, id);
  }
}

/** One mutex per physical family protects both sharing by ID and collisions by folder name. */
export async function syncRoot(
  ctx: Context,
  root: string,
  demands: Map<string, Demand>,
  readers: Reader[],
) {
  const keep = new Map<string, Checkout>();
  const prior = checkouts(ctx, root);
  holders(ctx, root, prior, demands);
  await parallel(prior, async (old) => {
    const demand = demands.get(old.skillId);
    if (demand && old.dir === join(root, 'koda-' + demand.row.name)) {
      keep.set(old.skillId, old);
      return;
    }
    try {
      await remove(ctx, old, readers);
    } catch {
      warn(ctx, readers);
    }
  });
  await parallel([...demands.values()], async (demand) => {
    try {
      await reconcile(ctx, root, keep.get(demand.row.id), demand, readers);
    } catch {
      warn(ctx, demand.readers);
    }
  });
}
