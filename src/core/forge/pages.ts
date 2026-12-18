import { fail, row, rows, text, digest, type Row } from './protocol';
import type { Client } from './client';

export const maxPages = 30;

export async function all(c: Client, path: string, field?: string, stale = false) {
  const { origin, base } = c.root;
  const first = new URL(origin + base + path);
  first.searchParams.set(c.bb ? 'pagelen' : 'per_page', '100');
  const values: Row[] = [];
  const visited = new Set<string>();
  let next = first;
  for (;;) {
    if (visited.has(next.href) || visited.size >= maxPages) fail();
    visited.add(next.href);
    const r = await c.request(next.href.slice((origin + base).length), { stale });
    const data = c.bb ? row(r.data).values : field ? row(r.data)[field] : r.data;
    values.push(...rows(data));
    if (values.length > 3000) fail();
    const link = c.bb ? row(r.data).next : r.link?.match(/<([^>]+)>;\s*rel="next"/)?.[1];
    if (!link && !r.next) return values;
    if (link) next = c.path(text(link), first.pathname);
    else {
      next = new URL(first);
      next.searchParams.set('page', text(r.next));
    }
    for (const k of new Set([...first.searchParams.keys(), ...next.searchParams.keys()])) {
      if (['page', 'after', 'before', 'cursor'].includes(k)) continue;
      if (digest(next.searchParams.getAll(k)) !== digest(first.searchParams.getAll(k)))
        fail('integrations.host_not_allowed');
    }
  }
}
export function slice<T>(
  c: Client,
  resource: string,
  list: T[],
  cursor: string | undefined,
  size: number,
) {
  const key = digest(c.t, resource, list);
  const offset = cursor ? Number(cursor.split('.')[0]) : 0;
  if (
    cursor &&
    (!Number.isSafeInteger(offset) ||
      offset <= 0 ||
      offset >= list.length ||
      cursor !== offset + '.' + digest(key, offset))
  )
    fail('forge.unavailable');
  const end = offset + size;
  return {
    items: list.slice(offset, end),
    nextCursor: end < list.length ? end + '.' + digest(key, end) : null,
  };
}
