import type { RandomSource } from '../../kernel';
import { envelopeId, wrapUntrusted } from '../envelope/envelope';
import type { Registry } from '../registry/registry';
import type { ResultStore } from '../result-store/result-store';
import { headTail, overBudget } from '../truncate/truncate';
import type { CallRow } from './calls';

/** The most of a stored result read back to rebuild what the model sees (head/tail of it). */
const REBUILD_BYTES = 4 * 1024 * 1024;
/** A tool no longer registered: the default result budget (L08 §5.4). */
const DEFAULT_MAX_TOKENS = 4_000;

/**
 * What the model gets for a call that had already finished when its step is driven again (a
 * crash between the call's end and the engine storing the result; adv-m3 tools #15): rebuilt from
 * the stored result exactly as `finishCall` shaped it — head/tail within the tool's budget with the
 * marker naming the blob, and the untrusted envelope with the call's `source` and `origin` —
 * never the bare 2,000-character preview.
 */
export async function storedModelResult(
  deps: { registry: Registry; results: ResultStore; random: RandomSource },
  row: CallRow,
): Promise<string> {
  let text = row.result_preview ?? '';
  if (row.result_blob !== null) {
    try {
      text = (await deps.results.page(row.step_id, 0, REBUILD_BYTES)).text;
    } catch {
      // The blob is gone: the preview is what is left; the marker still names the blob.
    }
  }
  const maxTokens = deps.registry.spec(row.tool_name)?.maxResultTokens ?? DEFAULT_MAX_TOKENS;
  let model = text;
  if (overBudget(text, maxTokens) || (row.result_blob !== null && row.truncated === 1)) {
    model = headTail(text, maxTokens, row.result_blob ?? 'none');
  }
  if (row.untrusted === 1) {
    model = wrapUntrusted(model, {
      id: envelopeId(deps.random),
      source: row.tool_name,
      origin: row.target,
    });
  }
  return model;
}
