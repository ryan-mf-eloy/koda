import { Worker } from 'node:worker_threads';
import * as z from 'zod';
import { KodaError } from '../kernel';
import { resolvers } from './owner-queries';
import type { BlobOwnerKind } from '../storage';
import type { UploadStore } from './resources';

const name = import.meta.url.endsWith('.ts') ? 'reconcile-worker.ts' : 'upload-reconcile.js';
const batch = z.strictObject({ kind: z.string(), rows: z.array(z.unknown()).min(1).max(500) });
type Apply = (kind: BlobOwnerKind, rows: unknown[]) => Promise<void>;

// The read-only worker cannot write refs. It waits for the single writer after each batch,
// bounding both the message queue and memory even when a large import must be repaired.
export async function scanRefs(deps: UploadStore, apply: Apply) {
  const worker = new Worker(deps.reconcileWorkerPath ?? new URL('./' + name, import.meta.url), {
    workerData: deps.db.conn.name,
    env: {},
    execArgv: [],
    stdout: true,
    stderr: true,
    resourceLimits: { maxOldGenerationSizeMb: 128 },
  });
  worker.stdout.resume();
  worker.stderr.resume();
  try {
    await new Promise<void>((resolve, reject) => {
      const fail = () => reject(new KodaError('core.internal'));
      worker.once('error', fail);
      worker.once('exit', fail);
      worker.on('message', (data: unknown) => {
        if (data === 'done') return resolve();
        const change = batch.safeParse(data);
        if (!change.success) return fail();
        const known = resolvers.find((r) => r.kind === change.data.kind);
        if (!known) return fail();
        void apply(known.kind, change.data.rows).then(() => worker.postMessage('next'), reject);
      });
    });
  } finally {
    await worker.terminate();
  }
}
