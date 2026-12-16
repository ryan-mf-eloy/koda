import { withinPrefix } from '@koda/contracts/security/media-host';
export { withinPrefix };
import type { Db } from '../../db';
import type { MediaAllowlist } from './address';

/**
 * `media_allowlist` (L03 §2, §5.10) read per check: an `https` URL whose host is a row's host
 * exactly and, for a default row with a `path_prefix`, whose path starts with it. Rows change
 * from the Privacy settings, so nothing is cached.
 */
export function createMediaAllowlist(db: Db): MediaAllowlist {
  const byHost = db.conn.prepare('select path_prefix from media_allowlist where host = ?');
  return {
    allows(url) {
      if (url.protocol !== 'https:' || url.username !== '' || url.password !== '') return false;
      const row = byHost.get(url.hostname.toLowerCase()) as
        { path_prefix: string | null } | undefined;
      if (!row) return false;
      return row.path_prefix === null || withinPrefix(url.pathname, row.path_prefix);
    },
  };
}
