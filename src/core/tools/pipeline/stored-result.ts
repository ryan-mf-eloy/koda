import type { Db } from '../../db';
import type { RandomSource } from '../../kernel';
import { envelopeId, wrapUntrusted } from '../envelope/envelope';
import type { Registry } from '../registry/registry';
import type { ResultStore } from '../result-store/result-store';
import { headTail, overBudget } from '../truncate/truncate';
import { readCall, type CallRow } from './calls';

/** The most of a stored result read back to rebuild what the model sees (head/tail of it). */
const REBUILD_BYTES = 4 * 1024 * 1024;
/** A tool no longer registered: the default result budget (L08 §5.4). */
const DEFAULT_MAX_TOKENS = 4_000;

interface StoredDeps {
  registry: Registry;
  results: ResultStore;
}

async function blobText(results: ResultStore, row: CallRow): Promise<string | undefined> {
  if (row.result_blob === null) return undefined;
  try {
    const page = await results.page(row.step_id, 0, REBUILD_BYTES);
    return page.totalBytes > 0 ? page.text : undefined;
  } catch {
    // A pruned or unreadable blob leaves only the preview.
    return undefined;
  }
}

/** Replay a finished call without entering its executor (adv-m3 tools #15). */
export async function storedModelResult(
  deps: StoredDeps & { random: RandomSource },
  row: CallRow,
): Promise<string> {
  const text = (await blobText(deps.results, row)) ?? row.result_preview ?? '';
  return shapeStored(deps, row, text, () => envelopeId(deps.random));
}

/** L07 §2. An absent blob uses history's explicit preview marker, never a silent prefix. */
export async function recoverModelResult(
  deps: StoredDeps & { db: Db },
  stepId: string,
  envelope: string,
): Promise<string | undefined> {
  const row = readCall(deps.db, stepId);
  if (!row) return undefined;
  const text = await blobText(deps.results, row);
  return text === undefined ? undefined : shapeStored(deps, row, text, () => envelope);
}

function shapeStored(deps: StoredDeps, row: CallRow, text: string, id: () => string): string {
  const maxTokens = deps.registry.spec(row.tool_name)?.maxResultTokens ?? DEFAULT_MAX_TOKENS;
  let model = text;
  if (overBudget(text, maxTokens) || (row.result_blob !== null && row.truncated === 1)) {
    model = headTail(text, maxTokens, row.result_blob ?? 'none');
  }
  if (row.untrusted === 1) {
    model = wrapUntrusted(model, {
      id: id(),
      source: row.tool_name,
      origin: row.target,
    });
  }
  return model;
}
