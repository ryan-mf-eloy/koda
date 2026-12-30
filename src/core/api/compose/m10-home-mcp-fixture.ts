import { TOOL_CLASSES } from '@koda/contracts/entities/tool';
import { onTestFinished, vi } from 'vitest';
import { toolDigest, type DynamicToolDefinition, type DynamicToolSource } from '../../tools';
import { newId } from './m10-home-fixture';
import * as covered from './covered';
import * as bundles from './m10-run-bundle';
import * as dispatcher from './m5-dispatch';

/**
 * A desktop with one MCP server that its hosts may use. The server itself is a function: what is
 * tested is who may call it, how often, and what the caller hears.
 */
export function notesServer() {
  const serverId = newId('mcp') as `mcp_${string}`;
  const run = vi.fn<DynamicToolSource['execute']>(() => Promise.resolve({ text: '"three notes"' }));
  const definition = JSON.stringify({
    description: 'Works with notes.',
    inputSchema: { type: 'object', properties: { text: { type: 'string' } } },
  });
  const toolOf = (name: string, declared: DynamicToolDefinition['declared']) => ({
    ...{ name, origin: 'mcp' as const, originRef: serverId, description: 'Works with notes.' },
    ...{ inputSchema: { type: 'object' }, hash: toolDigest(definition), declared, defaults: [] },
    ...{ timeoutMs: 30_000, tokenEstimate: 40 },
  });
  const tools: DynamicToolDefinition[] = [
    toolOf('notes__read', ['read']),
    toolOf('notes__write', ['write']),
    toolOf('notes__send', ['send']),
  ];
  const dynamic: DynamicToolSource = {
    visible: () => TOOL_CLASSES,
    list: () => tools,
    lookup: (name) => tools.find((tool) => tool.name === name),
    target: () => ({ serverId, configHash: 'a'.repeat(64), accountId: null }),
    execute: run,
  };

  const signings = vi.spyOn(covered, 'createCoveredSigning');
  const dispatch = dispatcher.dynamicTools;
  const makeTools = vi.spyOn(dispatcher, 'dynamicTools').mockImplementationOnce((deps) => ({
    ...dispatch(deps),
    dynamic,
  }));
  const build = bundles.runBundles;
  const offered = { on: true };
  const makeBundles = vi.spyOn(bundles, 'runBundles').mockImplementation((...parts) => {
    const made = build(...parts);
    return {
      ...made,
      async build(...asked) {
        const bundle = await made.build(...asked);
        if (!offered.on) return bundle;
        const mcpTools = tools.map(({ name }) => ({
          ...{ serverId, name, definition, raised: [], via: 'home' as const },
        }));
        const mcp = [{ serverId, tools: tools.map(({ name }) => name) }];
        return {
          ...bundle,
          tools: { ...bundle.tools, mcpTools },
          home: { ...bundle.home, mcp },
        };
      },
    };
  });
  onTestFinished(() => {
    signings.mockRestore();
    makeTools.mockRestore();
    makeBundles.mockRestore();
  });
  return {
    ...{ serverId, run, tools, offered },
    /** The registry of the desktop knows a tool by its row, which the desktop has signed. */
    async install(): Promise<void> {
      const made = signings.mock.results[0];
      if (made?.type !== 'return') throw new Error('no signing');
      const signing = made.value;
      const table = 'tool_definitions';
      await signing.write(
        tools.map(({ name: key }) => ({ table, key, op: 'insert' as const })),
        (tx, ticket) => {
          for (const { name, declared, hash } of tools) {
            tx.conn
              .prepare(
                `insert into tool_definitions (name, origin, origin_ref, group_key, description,
                   input_schema, classes, timeout_ms, timeout_max_ms, definition_hash,
                   token_estimate, updated_at)
                 values (?, 'mcp', ?, 'mcp', 'notes', '{"type":"object"}', ?, 30000, 30000, ?, 40, 0)`,
              )
              .run(name, serverId, JSON.stringify(declared), hash);
            signing.signStored(tx, table, name, ticket);
          }
        },
      );
    },
  };
}
