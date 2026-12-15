import * as z from 'zod';
import type { Db } from '../../db';
import { KodaError } from '../../kernel';
import type { ToolBlobs } from '../ports';
import { utf8Boundary } from '../truncate/truncate';

/**
 * Stored tool results (L08 §5.4): the whole redacted result in a blob owned by its call, paged
 * back byte-identical by `read_tool_output` and `toolCalls.output`. A page never splits a UTF-8
 * sequence; `nextOffset` is a byte offset.
 */

export interface ResultPage {
  text: string;
  nextOffset: number | null;
  totalBytes: number;
}

export interface StoredResultSource {
  stepId: string;
  sessionId: string;
  toolName: string;
  untrusted: boolean;
  target: string | null;
}

const RowSchema = z.object({
  step_id: z.string(),
  session_id: z.string(),
  tool_name: z.string(),
  result_blob: z.string().nullable(),
  result_preview: z.string().nullable(),
  untrusted: z.number(),
  target: z.string().nullable(),
});

export interface ResultStore {
  store(stepId: string, bytes: Uint8Array): Promise<string>;
  /** `toolCalls.output`: any call's stored result. */
  page(stepId: string, offset: number, limit: number): Promise<ResultPage>;
  /** `read_tool_output`: a `blb_` or step id of a call of the same session. */
  pageRef(
    ref: string,
    sessionId: string,
    offset: number,
    limit: number,
  ): Promise<{ page: ResultPage; source: StoredResultSource }>;
}

export function createResultStore(deps: { db: Db; blobs: ToolBlobs }): ResultStore {
  const byStep = deps.db.conn.prepare(
    `select step_id, session_id, tool_name, result_blob, result_preview, untrusted, target
     from tool_calls where step_id = ?`,
  );
  const byBlob = deps.db.conn.prepare(
    `select step_id, session_id, tool_name, result_blob, result_preview, untrusted, target
     from tool_calls where result_blob = ? and session_id = ? order by requested_at limit 1`,
  );

  async function read(
    row: z.infer<typeof RowSchema>,
    offset: number,
    limit: number,
  ): Promise<ResultPage> {
    if (row.result_blob === null) {
      const bytes = new TextEncoder().encode(row.result_preview ?? '');
      return slice(bytes, offset, limit);
    }
    const total = deps.blobs.size(row.result_blob) ?? 0;
    if (offset >= total) return { text: '', nextOffset: null, totalBytes: total };
    // Read 3 extra bytes so the boundary check sees the continuation bytes after the cut.
    const chunk = await deps.blobs.read(
      row.result_blob,
      offset,
      Math.min(limit + 3, total - offset),
    );
    const end = offset + limit >= total ? chunk.length : utf8Boundary(chunk, limit);
    const text = new TextDecoder().decode(chunk.subarray(0, end));
    const next = offset + end;
    return { text, nextOffset: next >= total ? null : next, totalBytes: total };
  }

  function slice(bytes: Uint8Array, offset: number, limit: number): ResultPage {
    if (offset >= bytes.length) return { text: '', nextOffset: null, totalBytes: bytes.length };
    const end = offset + utf8Boundary(bytes.subarray(offset), limit);
    return {
      text: new TextDecoder().decode(bytes.subarray(offset, end)),
      nextOffset: end >= bytes.length ? null : end,
      totalBytes: bytes.length,
    };
  }

  return {
    async store(stepId, bytes) {
      return (await deps.blobs.put(bytes, { kind: 'tool_result', id: stepId })).id;
    },
    async page(stepId, offset, limit) {
      const raw: unknown = byStep.get(stepId);
      if (raw === undefined) throw new KodaError('tool.call_not_found', { params: { stepId } });
      return read(RowSchema.parse(raw), offset, limit);
    },
    async pageRef(ref, sessionId, offset, limit) {
      const raw: unknown = ref.startsWith('blb_') ? byBlob.get(ref, sessionId) : byStep.get(ref);
      const row = raw === undefined ? undefined : RowSchema.parse(raw);
      if (!row || row.session_id !== sessionId) {
        throw new KodaError('tool.call_not_found', { params: { stepId: ref } });
      }
      return {
        page: await read(row, offset, limit),
        source: {
          stepId: row.step_id,
          sessionId: row.session_id,
          toolName: row.tool_name,
          untrusted: row.untrusted === 1,
          target: row.target,
        },
      };
    },
  };
}
