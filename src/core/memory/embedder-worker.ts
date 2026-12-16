import { basename, dirname } from 'node:path';
import { parentPort, workerData } from 'node:worker_threads';
import * as z from 'zod';
import { assetPath, cached, readAsset } from './assets';
import { MODEL_FILES } from './models';
import { rank } from './ranking';
import { vectorAvailable } from './vector-tables';
import { Request, type Work } from './worker-protocol';

const options = z
  .strictObject({ cacheDir: z.string().min(1), dbFile: z.string().min(1).optional() })
  .parse(workerData);

async function extractor() {
  const { env, pipeline } = await import('@huggingface/transformers');
  env.allowRemoteModels = false;
  env.allowLocalModels = true;
  env.useFSCache = false;
  env.useBrowserCache = false;
  env.useCustomCache = false;
  const root = assetPath(options.cacheDir, 'e5');
  if (!(await cached(options.cacheDir, 'e5'))) throw new Error('integrity');
  env.localModelPath = dirname(root);
  return pipeline('feature-extraction', basename(root), {
    device: 'cpu',
    dtype: 'q8',
    local_files_only: true,
    session_options: { intraOpNumThreads: 2, interOpNumThreads: 1 },
  });
}

async function recognizer() {
  const { createWorker } = await import('tesseract.js');
  const root = assetPath(options.cacheDir, 'ocr');
  const langs = await Promise.all(
    MODEL_FILES.ocr.map(async (file) => ({
      code: file.name.split('.')[0] ?? '',
      data: await readAsset(root, file),
    })),
  );
  return createWorker(langs, 1, { cacheMethod: 'none', gzip: false, errorHandler: () => {} });
}

async function reader() {
  if (!options.dbFile) throw new Error('missing database');
  const { default: Database } = await import('better-sqlite3');
  const db = new Database(options.dbFile, { readonly: true, fileMustExist: true });
  db.pragma('trusted_schema = OFF');
  try {
    const vec = await import('sqlite-vec');
    vec.load(db);
  } catch {
    /* The reader can still serve FTS. */
  }
  return db;
}
let model: ReturnType<typeof extractor> | undefined;
let ocr: ReturnType<typeof recognizer> | undefined;
let connection: ReturnType<typeof reader> | undefined;

async function handle(work: Work) {
  switch (work.op) {
    case 'rank': {
      const db = await (connection ??= reader());
      if (work.input.vector && !vectorAvailable(db)) delete work.input.vector;
      return db.transaction(() => rank(db, work.input))();
    }
    case 'embed': {
      const run = await (model ??= extractor());
      const output = await run(
        work.texts.map((s) => work.mode + ': ' + s),
        { pooling: 'mean', normalize: true },
      );
      if (!(output.data instanceof Float32Array) || output.data.length !== 384 * work.texts.length)
        throw new Error('dimensions');
      const data = output.data;
      return work.texts.map((_, i) => data.slice(i * 384, (i + 1) * 384));
    }
    case 'ocr': {
      const engine = await (ocr ??= recognizer());
      const result = await engine.recognize(Buffer.from(work.image));
      return result.data.text;
    }
  }
}
parentPort?.on('message', (raw: unknown) => {
  const work = Request.safeParse(raw);
  if (!work.success) {
    parentPort?.postMessage(null);
    return;
  }
  void handle(work.data)
    .then((value) => parentPort?.postMessage(value))
    .catch(() => parentPort?.postMessage(null));
});
