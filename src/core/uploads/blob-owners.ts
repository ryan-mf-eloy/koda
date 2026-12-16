import * as z from 'zod';
import { isId } from '@koda/contracts/ids';
import { BlobIdSchema } from '@koda/contracts/entities/storage';
import type { Principal } from '@koda/contracts/principal';
import { KodaError } from '../kernel';
import { resolvers, type Gate, type BlobVisibility } from './owner-queries';
import { scanRefs } from './reconcile';
import { RETAIN_MS } from './derivatives';
import type { createDownloads } from './downloads';
import type { UploadStore } from './resources';

export type { BlobVisibility } from './owner-queries';
const link = z.object({ blob_id: BlobIdSchema, owner_id: z.string().min(1) });
const scope = z.object({ scope: z.string(), visible: z.int() });
const ref = z.object({ owner_kind: z.string(), owner_id: z.string(), created_at: z.int() });
const CHAIN_LIMIT = 8;
const REVIEW_TTL = 60 * 60_000;
function reviewText(owner: string) {
  const match = /^review:(imp_[A-Za-z0-9]+):text:[0-9]+$/.exec(owner);
  return !!match?.[1] && isId('imp', match[1]);
}

export function createOwners(
  deps: UploadStore,
  visibility: BlobVisibility,
  downloads: ReturnType<typeof createDownloads>,
) {
  const { db, blobs, clock } = deps;
  const refs = db.conn.prepare(
    'SELECT owner_kind,owner_id,created_at FROM blob_refs WHERE blob_id=?',
  );
  const lookups = new Map(
    resolvers.map((r) => [
      String(r.kind),
      {
        gate: r.gate,
        lookup: db.conn.prepare(
          `SELECT scope,visible FROM (${r.query}) WHERE blob_id=? AND owner_id=?`,
        ),
      },
    ]),
  );
  function checkGate(
    principal: Principal,
    gate: Gate,
    row: z.infer<typeof scope>,
    seen: Set<string>,
  ): boolean {
    if (gate === 'source')
      return row.visible > clock.now() - RETAIN_MS && permitted(principal, row.scope, seen);
    if (gate === 'receipt')
      return (
        row.visible > clock.now() && (row.scope === principal || principal === 'local-desktop')
      );
    if (principal === 'local-desktop') return true;
    return row.visible === 1 && gate !== 'local' && visibility[gate](principal, row.scope);
  }
  function permitted(principal: Principal, id: string, seen: Set<string>): boolean {
    if (seen.size >= CHAIN_LIMIT || seen.has(id) || blobs.info(id)?.status !== 'ok') return false;
    const chain = new Set(seen).add(id);
    for (const raw of refs.all(id)) {
      const { owner_kind, owner_id, created_at } = ref.parse(raw);
      if (owner_kind === 'skill_file' && reviewText(owner_id)) {
        if (principal === 'local-desktop' && created_at > clock.now() - REVIEW_TTL) return true;
        continue;
      }
      if (owner_kind === 'artifact_download') {
        if (downloads.allowed(principal, owner_id, id)) return true;
        continue;
      }
      const entry = lookups.get(owner_kind);
      if (!entry) {
        if (principal === 'local-desktop') return true;
        continue;
      }
      const row = scope.safeParse(entry.lookup.get(id, owner_id));
      if (row.success && checkGate(principal, entry.gate, row.data, chain)) return true;
    }
    return false;
  }
  function authorize(principal: Principal, id: string) {
    const info = blobs.info(id);
    if (info?.status !== 'ok') throw new KodaError('blob.not_found');
    if (!permitted(principal, id, new Set())) throw new KodaError('blob.forbidden');
    return info;
  }
  async function reconcile() {
    await scanRefs(deps, async (kind, differences) => {
      const lookup = lookups.get(kind)?.lookup;
      if (!lookup) return;
      await db.writeBatches(differences, (tx, raw) => {
        const row = link.safeParse(raw);
        if (!row.success) return;
        const { owner_id: id, blob_id } = row.data;
        if (lookup.get(blob_id, id) && blobs.info(blob_id)) blobs.addRef(tx, blob_id, { kind, id });
        else blobs.removeRef(tx, blob_id, { kind, id });
      });
    });
  }
  function reviewFile(id: string) {
    return refs.all(id).some((raw) => {
      const { owner_kind, owner_id } = ref.parse(raw);
      return owner_kind === 'skill_file' && reviewText(owner_id);
    });
  }
  return { authorize, reconcile, reviewFile };
}
