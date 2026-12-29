import { fail, row, rows, text, digest, type Row } from './protocol';
import type { Client } from './client';

export const maxPages = 30;

export interface Window<T> {
  items: T[];
  /** The provider has older entries that were not read. */
  more: boolean;
}
async function read(
  c: Client,
  path: string,
  field: string | undefined,
  stale: boolean,
  enough: (values: Row[]) => boolean,
): Promise<Window<Row>> {
  const { origin, base } = c.root;
  const first = new URL(origin + base + path);
  first.searchParams.set(c.bb ? 'pagelen' : 'per_page', '100');
  const items: Row[] = [];
  const visited = new Set<string>();
  let next = first;
  for (;;) {
    if (visited.has(next.href)) fail();
    visited.add(next.href);
    const r = await c.request(next.href.slice((origin + base).length), { stale });
    const data = c.bb ? row(r.data).values : field ? row(r.data)[field] : r.data;
    items.push(...rows(data));
    const link = c.bb ? row(r.data).next : r.link?.match(/<([^>]+)>;\s*rel="next"/)?.[1];
    if (!link && !r.next) return { items, more: false };
    if (visited.size >= maxPages || enough(items)) return { items, more: true };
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
/** A collection that is only useful when complete, such as the files or jobs of one object. */
export async function all(c: Client, path: string, field?: string) {
  const { items, more } = await read(c, path, field, false, () => false);
  if (more || items.length > 3000) fail();
  return items;
}
/** The newest entries of a list without a limit. Reads no further than `enough` (R4071). */
export function recent(
  c: Client,
  path: string,
  enough: (values: Row[]) => boolean,
  field?: string,
) {
  return read(c, path, field, true, enough);
}
/** Entries a page needs, plus one that proves whether another page exists. */
export function reach(cursor: string | undefined, size: number) {
  const offset = cursor ? Number(cursor.split('.')[0]) : 0;
  return (Number.isSafeInteger(offset) && offset > 0 ? offset : 0) + size + 1;
}
export function slice<T>(
  c: Client,
  resource: string,
  list: T[],
  cursor: string | undefined,
  size: number,
  more = false,
) {
  // Bound to the entries already delivered, so reading further does not end the listing.
  const key = (end: number) => digest(c.t, resource, list.slice(0, end), end);
  const offset = cursor ? Number(cursor.split('.')[0]) : 0;
  if (
    cursor &&
    (!Number.isSafeInteger(offset) ||
      offset <= 0 ||
      offset >= list.length ||
      cursor !== offset + '.' + key(offset))
  )
    fail('forge.unavailable');
  const end = offset + size;
  return {
    items: list.slice(offset, end),
    nextCursor: end < list.length || more ? end + '.' + key(end) : null,
  };
}
