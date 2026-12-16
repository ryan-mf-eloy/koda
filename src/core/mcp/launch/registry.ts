import * as z from 'zod';
import { McpRegistryEntrySchema } from '@koda/contracts/entities/mcp';
import { KodaError, type Clock } from '../../kernel';
import type { Db } from '../../db';
import type { ConnectionTransport } from '../../provider-net';

const item = McpRegistryEntrySchema.extend({
  packages: z
    .array(
      McpRegistryEntrySchema.shape.packages.element
        .extend({
          transport: z.union([z.string(), z.object({ type: z.string() }).transform((v) => v.type)]),
        })
        .strip(),
    )
    .default([]),
  remotes: z.array(McpRegistryEntrySchema.shape.remotes.element.strip()).default([]),
}).strip();
const response = z.object({
  servers: z.array(z.object({ server: item })).max(30),
  metadata: z.object({ nextCursor: z.string().min(1).max(512).optional() }).optional(),
});
const cached = z.strictObject({
  items: z.array(McpRegistryEntrySchema).max(30),
  nextCursor: z.string().nullable(),
});
type Deps = { db: Db; clock: Clock; transport: ConnectionTransport };
export async function searchRegistry(
  d: Deps,
  input: { query: string; cursor?: string | undefined },
  signal: AbortSignal,
) {
  const { query, cursor = '' } = input;
  const page = d.db.conn
    .prepare(
      'SELECT payload_json, fetched_at FROM mcp_registry_cache WHERE server_name=? AND version=?',
    )
    .get(query, cursor) as { payload_json: string; fetched_at: number } | undefined;
  const ageMs = page ? Math.max(0, d.clock.now() - page.fetched_at) : 0;
  const local = () => ({ ...cached.parse(JSON.parse(page?.payload_json ?? 'null')), ageMs });
  if (page && ageMs < 86400000) return local();
  try {
    const url = new URL('https://registry.modelcontextprotocol.io/v0.1/servers');
    url.search = new URLSearchParams({ search: query, cursor, limit: '30' }).toString();
    const result = await d.transport.send(new Request(url, { redirect: 'manual', signal }), {
      kind: 'registry',
    });
    if (!result.ok) throw new KodaError('mcp.registry_unreachable');
    const parsed = response.parse(await result.json());
    const rows = {
      items: parsed.servers.map((s) => s.server),
      nextCursor: parsed.metadata?.nextCursor ?? null,
    };
    d.db.write((tx) =>
      tx.conn
        .prepare('INSERT OR REPLACE INTO mcp_registry_cache VALUES(?,?,?,?)')
        .run(query, cursor, JSON.stringify(rows), d.clock.now()),
    );
    return { ...rows, ageMs: 0 };
  } catch {
    if (signal.aborted) throw new KodaError('rpc.cancelled');
    if (page) return local();
    throw new KodaError('mcp.registry_unreachable');
  }
}
