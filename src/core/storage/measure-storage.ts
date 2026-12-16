import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';
import * as z from 'zod';
import { AgentStorageSchema } from '@koda/contracts/entities/agent-import';
import { KodaError } from '../kernel';

interface Measurement {
  agentId: string;
  outputDir: string;
}
const reply = z.array(AgentStorageSchema.shape.breakdown.nullable());

/** The Core and CLI share a chunk in out/main/chunks, while the worker is a main entry. */
function workerEntry() {
  const file = fileURLToPath(import.meta.url);
  const dir = dirname(file);
  if (file.endsWith('.ts')) {
    return { path: join(dir, 'storage-recount.ts'), execArgv: ['--experimental-strip-types'] };
  }
  return {
    path: join(basename(dir) === 'chunks' ? dirname(dir) : dir, 'storage-recount.js'),
    execArgv: [],
  };
}

export async function measureStorage(
  dbFile: string,
  agents: readonly Measurement[],
  signal?: AbortSignal,
): Promise<z.infer<typeof reply>> {
  if (signal?.aborted) throw new KodaError('rpc.cancelled');
  const entry = workerEntry();
  try {
    const worker = new Worker(entry.path, {
      workerData: { dbFile, agents },
      execArgv: entry.execArgv,
      env: {},
      resourceLimits: { maxOldGenerationSizeMb: 96 },
    });
    // Terminating a worker during native SQLite initialization can abort the parent.
    const abort = () => worker.postMessage('stop');
    signal?.addEventListener('abort', abort, { once: true });
    try {
      // Wait for exit so no read connection survives a wipe, replacement or shutdown.
      const response = await new Promise<unknown>((resolve) => {
        let value: unknown;
        worker.once('error', () => {
          value = undefined;
        });
        worker.once('message', (result: unknown) => {
          value = result;
        });
        worker.once('exit', (code) => resolve(code === 0 ? value : undefined));
      });
      if (signal?.aborted) throw new KodaError('rpc.cancelled');
      return reply.length(agents.length).parse(response);
    } finally {
      signal?.removeEventListener('abort', abort);
    }
  } catch {
    throw new KodaError(signal?.aborted ? 'rpc.cancelled' : 'storage.dir_unavailable');
  }
}
