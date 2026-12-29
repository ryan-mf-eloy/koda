import * as z from 'zod';
import type { WriteTx } from '../../db';
import type { SyncCtx } from './context';
import type { UpstreamSelf } from './ports';

/** Who an account is at the tracker, as it said last. */

const Self = z.object({ id: z.string(), name: z.string(), siteId: z.string() });
const key = (accountId: string) => `task-sync.self:${accountId}`;

export function selfOf(
  { meta }: Pick<SyncCtx, 'meta'>,
  accountId: string,
): UpstreamSelf | undefined {
  const parsed = Self.safeParse(meta.get(key(accountId)));
  return parsed.success ? parsed.data : undefined;
}

export function keepSelf(
  ctx: Pick<SyncCtx, 'meta'>,
  tx: WriteTx,
  accountId: string,
  self: UpstreamSelf,
) {
  ctx.meta.set(tx, key(accountId), { id: self.id, name: self.name, siteId: self.siteId });
}

/** The labels a link's tracker has, so that one added here is known to exist there (R4283). */
const labelsKey = (linkId: string) => `task-sync.labels:${linkId}`;
const Names = z.array(z.string());

export function labelsOf({ meta }: Pick<SyncCtx, 'meta'>, linkId: string): readonly string[] {
  const parsed = Names.safeParse(meta.get(labelsKey(linkId)));
  return parsed.success ? parsed.data : [];
}

export function keepLabels(
  ctx: Pick<SyncCtx, 'meta'>,
  tx: WriteTx,
  linkId: string,
  names: readonly string[],
): void {
  ctx.meta.set(tx, labelsKey(linkId), [...names]);
}
