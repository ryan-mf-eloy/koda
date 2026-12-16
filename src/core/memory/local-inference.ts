import { Worker } from 'node:worker_threads';
import type { ZodType } from 'zod';
import { KodaError, type Clock } from '../kernel';
import type { LocalInference } from './runtime-ports';
import { Results, type Work } from './worker-protocol';

export interface InferenceOptions {
  workerUrl: URL;
  clock: Clock;
  cacheDir: string;
  dbFile?: string;
}

// Serialize messages to a worker. A timeout discards that instance and its entire reply channel.
function channel(opts: InferenceOptions, reader: boolean) {
  let worker: Worker | undefined;
  let queue = Promise.resolve();
  let closed = false;
  let cancel: (() => void) | undefined;
  const failed = () => new KodaError('embedding.unavailable');
  async function stop() {
    const current = worker;
    worker = undefined;
    await current?.terminate();
  }
  function launch() {
    const w = new Worker(opts.workerUrl, {
      env: {},
      execArgv: [],
      workerData: { cacheDir: opts.cacheDir, ...(reader ? { dbFile: opts.dbFile } : {}) },
    });
    w.on('error', () => {
      if (w === worker) {
        worker = undefined;
        cancel?.();
      }
    });
    w.on('exit', () => {
      if (w === worker) {
        worker = undefined;
        cancel?.();
      }
    });
    return w;
  }
  async function send<T>(work: Work, output: ZodType<T>, signal: AbortSignal): Promise<T> {
    if (closed || signal.aborted) throw failed();
    const w = (worker ??= launch());
    return new Promise<T>((resolve, reject) => {
      const finish = () => {
        timer();
        signal.removeEventListener('abort', abort);
        w.off('message', receive);
        cancel = undefined;
      };
      function abort() {
        finish();
        void stop().then(
          () => reject(failed()),
          () => reject(failed()),
        );
      }
      function receive(raw: unknown) {
        const parsed = output.safeParse(raw);
        if (!parsed.success) {
          abort();
          return;
        }
        finish();
        resolve(parsed.data);
      }
      const timer = opts.clock.setTimer(work.op === 'ocr' ? 60_000 : 120_000, abort);
      cancel = abort;
      signal.addEventListener('abort', abort, { once: true });
      w.once('message', receive);
      try {
        w.postMessage(work);
      } catch {
        abort();
      }
    });
  }
  function schedule<T>(work: Work, output: ZodType<T>, signal: AbortSignal) {
    const result = queue.then(() => send(work, output, signal));
    queue = result.then(
      () => {},
      () => {},
    );
    return result;
  }
  return {
    schedule,
    async close() {
      closed = true;
      cancel?.();
      await queue;
      await stop();
    },
  };
}

export function createLocalInference(opts: InferenceOptions): LocalInference {
  const model = channel(opts, false);
  const query = channel(opts, true);
  return {
    embed: (texts, mode, signal) =>
      model.schedule({ op: 'embed', texts, mode }, Results.embed, signal),
    ocr: (image, signal) =>
      model.schedule({ op: 'ocr', image: Uint8Array.from(image) }, Results.ocr, signal),
    ...(opts.dbFile
      ? { rank: (input, signal) => query.schedule({ op: 'rank', input }, Results.rank, signal) }
      : {}),
    async close() {
      await Promise.all([model.close(), query.close()]);
    },
  };
}
