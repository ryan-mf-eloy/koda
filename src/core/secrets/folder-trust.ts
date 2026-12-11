import type { TrustedFolder } from '@koda/contracts/entities/vault';
import type { Principal } from '@koda/contracts/principal';
import type { KodaOutputs } from '@koda/contracts/rpc';
import type { ChangeFeed, Db } from '../db';
import { KodaError, toIso, type Clock } from '../kernel';
import { vaultTopic, type Emitter } from './emit';
import {
  canonical,
  isForbiddenFolder,
  isWithin,
  pathApi,
  resolvedForCheck,
  stripTrailing,
} from './folder-paths';
import type { FolderTrust } from './ports';
import { projectConfig } from './project-config';
import type { Vault } from './vault';

/**
 * Folder trust (L03 §4.3, §5.13). `trusted_folders` is the source of truth. A trust is a covered
 * write: it needs an unlocked vault (`vault.locked` / `vault.unavailable`), and until the row MAC
 * of M3 the row is written with `mac = 'unsigned'` (R98). An untrust never fails on vault state;
 * until M3's revocation overlay exists it deletes the row directly.
 */

interface Row {
  path: string;
  granted_at: number;
}

export interface FolderTrustDeps {
  db: Db;
  feed: ChangeFeed;
  clock: Clock;
  emit: Emitter;
  vault: Vault;
  platform: string;
  /** The Koda data directory (and any other Koda data dir to protect). */
  dataDirs: readonly string[];
  homeDir(): Promise<string>;
}

export function createFolderTrust(deps: FolderTrustDeps) {
  const api = pathApi(deps.platform);
  const listStmt = deps.db.conn.prepare(
    'select path, granted_at from trusted_folders where revoked_at is null order by path',
  );
  const rows = () => listStmt.all() as Row[];

  const list = (): TrustedFolder[] =>
    rows().map((r) => ({ path: r.path, grantedAt: toIso(r.granted_at) }));

  const forbidden = async (path: string): Promise<boolean> => {
    const home = await deps.homeDir();
    const dataDirs = deps.dataDirs.flatMap((d) => [d, canonical(d, api) ?? d]);
    const homes = [home, canonical(home, api) ?? home];
    return homes.some((h) => isForbiddenFolder(path, { home: h, dataDirs, api }));
  };

  async function trust(
    inputPath: string,
    principal: Principal,
  ): Promise<KodaOutputs['folders']['trust']> {
    const path = canonical(inputPath, api);
    if (path === undefined) throw new KodaError('fs.not_found');
    if ((await forbidden(path)) || (await forbidden(inputPath))) {
      throw new KodaError('folder.forbidden');
    }
    deps.vault.requireSigning();
    const { configFiles, configHash } = await projectConfig(path, api, String(deps.clock.now()));
    deps.vault.requireSigning(); // the vault may have locked while the files were read
    const changeSeq = deps.db.write((tx) => {
      tx.conn
        .prepare(
          `insert into trusted_folders (path, granted_at, granted_by, config_hash, revoked_at, mac)
           values (?, ?, ?, ?, null, 'unsigned')
           on conflict (path) do update set granted_at = excluded.granted_at,
             granted_by = excluded.granted_by, config_hash = excluded.config_hash,
             revoked_at = null, mac = 'unsigned'`,
        )
        .run(path, deps.clock.now(), principal, configHash);
      deps.emit.emit(tx, 'folder.trusted', principal, { path, configFiles });
      return deps.feed.append(tx, [vaultTopic(path)]);
    });
    return { value: { path, configFiles }, changeSeq };
  }

  function untrust(inputPath: string, principal: Principal): KodaOutputs['folders']['untrust'] {
    const candidates = new Set([stripTrailing(inputPath, api)]);
    const real = canonical(inputPath, api);
    if (real) candidates.add(real);
    const changeSeq = deps.db.write((tx) => {
      const del = tx.conn.prepare('delete from trusted_folders where path = ?');
      const removed = [...candidates].filter((p) => del.run(p).changes > 0);
      for (const path of removed) deps.emit.emit(tx, 'folder.untrusted', principal, { path });
      return removed.length > 0
        ? deps.feed.append(
            tx,
            removed.map((p) => ({ topic: 'vault', entityId: p, op: 'delete' as const })),
          )
        : deps.feed.head();
    });
    return { value: { ok: true }, changeSeq };
  }

  const port: FolderTrust = {
    list,
    isTrusted(path) {
      // Resolved first: a lexical prefix test would trust `<trusted>/../x` or a link inside.
      const target = resolvedForCheck(path.normalize('NFC'), api);
      return target !== undefined && rows().some((r) => isWithin(r.path, target, api));
    },
  };

  return { trust, untrust, list, port };
}

export type FolderTrustImpl = ReturnType<typeof createFolderTrust>;
