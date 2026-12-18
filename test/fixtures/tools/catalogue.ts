import type { KodaClient } from '@koda/contracts/rpc';
import type { ToolDefinitionView } from '@koda/contracts/entities/tool';

export async function nativeDefinitions(client: KodaClient) {
  const rows: ToolDefinitionView[] = [];
  const seen = new Set<string>();
  let cursor: string | undefined;
  do {
    const page = await client.tools.list({
      origin: 'native',
      limit: 20,
      ...(cursor ? { cursor } : {}),
    });
    for (const tool of page.items) {
      if (seen.has(tool.name)) throw new Error('Repeated tool in catalogue');
      seen.add(tool.name);
      rows.push(tool);
    }
    cursor = page.nextCursor ?? undefined;
    if (cursor && page.items.length === 0) throw new Error('Empty intermediate catalogue page');
  } while (cursor);
  return rows;
}
