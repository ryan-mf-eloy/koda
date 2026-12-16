/** Private reviews and one-time destructive selections must be read afresh per dialog. */
export async function readAllPages<T>(
  load: (cursor?: string) => Promise<{ items: T[]; nextCursor?: string | null }>,
) {
  const items: T[] = [];
  const seen = new Set<string>();
  let cursor: string | undefined;
  do {
    const page = await load(cursor);
    items.push(...page.items);
    cursor = page.nextCursor ?? undefined;
    if (cursor) {
      if (seen.has(cursor)) throw new Error('Repeated cursor');
      seen.add(cursor);
    }
  } while (cursor);
  return items;
}
