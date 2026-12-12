import { existsSync } from 'node:fs';
import { open } from 'node:fs/promises';
import { KodaError } from '../../kernel';
import type { Secrets } from '../../secrets';
import type { Storage } from '../../storage';
import {
  createToolsModule,
  type ToolBlobs,
  type ToolCoveredWrites,
  type ToolsModule,
} from '../../tools';
import type { Kernel } from './types';

/**
 * Step 5 of the M3 breakdown §2.5 (T): the tools module — registry (definitions upserted at boot,
 * L08 AC 1), result store over L02 blobs, background jobs, and the facade of `tools.*`,
 * `toolCalls.*` and `shellJobs.*`. The pipeline is built by the runner once S, G and A are composed
 * (`tools.pipeline(ports)`).
 */
export function createTools(k: Kernel, deps: { secrets: Secrets; storage: Storage }): ToolsModule {
  const { vault } = deps.secrets;
  // L03 §5.14 through M's row MAC. Until M lands the vault's declared ports throw `core.internal`,
  // so `tools.setOverride` of a covered column fails closed; the uncovered `deferred` works.
  const covered: ToolCoveredWrites = {
    vaultUnlocked: () => vault.state() === 'unlocked',
    prepare: (change) =>
      vault.prepareCovered([
        { table: change.table, key: change.key, op: 'update', values: change.values },
      ]),
    rowMac: (tx, key, canonical, ticket) =>
      vault.rowMac('tool_definitions', key, canonical, tx, ticket),
    narrow: () => {
      throw new KodaError('core.internal', {
        detail: 'covered-row overlay arrives with the row MAC',
      });
    },
    overlay: () => null,
  };
  const { blobs } = deps.storage;
  const toolBlobs: ToolBlobs = {
    put: async (bytes, owner) => ({
      id: (await blobs.put(bytes, owner, { mime: 'text/plain' })).id,
    }),
    size: (id) => blobs.info(id)?.sizeBytes ?? null,
    async read(id, offset, length) {
      const handle = await open(blobs.pathOf(id), 'r');
      try {
        const buffer = new Uint8Array(length);
        const { bytesRead } = await handle.read(buffer, 0, length, offset);
        return buffer.subarray(0, bytesRead);
      } finally {
        await handle.close();
      }
    },
  };
  const tools = createToolsModule({
    db: k.db,
    feed: k.feed,
    events: k.events,
    settings: k.settings,
    clock: k.clock,
    ids: k.ids,
    redactor: deps.secrets.redactor,
    covered,
    blobs: toolBlobs,
    dataDir: k.opened.layout.root,
    env: process.env,
    platform: process.platform,
    shellPath: existsSync('/bin/bash') ? '/bin/bash' : '/bin/sh',
  });
  // Boot runs its synchronous part now (definitions upserted, jobs of a previous Core marked lost)
  // so the first `tools.list` already answers; the trash purge finishes in the background.
  void tools.boot().catch((error: unknown) => k.logger.warn('tools boot failed', { error }));
  k.bus.on('core.stopping', () => tools.close());
  return tools;
}
