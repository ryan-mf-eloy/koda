import * as z from 'zod';
import { KodaError } from '../../kernel';
import { sha256Hex } from '../../workspace';
import { estimateTokens } from '../registry/definition';
import { defineTool, type ToolResult } from '../registry/spec';
import { FILE_BASE, looksBinary, resolveFor, type FileToolDeps } from './common';

/** `read_file` and `read_tool_output` (L08 §5.10, §5.4, §5.5). */

const READ_LABEL = { labelKey: 'tool.label.read', activityKey: 'tool.activity.reading' };

const ReadFileInput = z
  .object({
    path: z.string().min(1).max(4096),
    offset_line: z.number().int().min(1).default(1),
    limit_lines: z.number().int().min(1).max(10_000).default(2000),
  })
  .strict();

export interface ReadFileOutput {
  path: string;
  content: string;
  total_lines: number;
  next_offset?: number;
  mime: string;
  sha256: string;
}

/**
 * Whole lines from `offset_line` up to `limit_lines` and the result budget (never head/tail
 * truncated, §5.4). Binary files fail `tool.binary_file` (images and PDF need L14, M5).
 */
export function readFileTool(deps: FileToolDeps) {
  return defineTool<z.infer<typeof ReadFileInput>, ReadFileOutput>({
    ...FILE_BASE,
    name: 'read_file',
    description:
      'Read a text file. Returns whole lines starting at offset_line (1-based), at most limit_lines; when more remain, next_offset is the line to continue from.',
    input: ReadFileInput,
    classes: ['read'],
    taints: false,
    concurrency: 'parallel',
    view: { kind: 'read', ...READ_LABEL, target: (i) => i.path },
    async execute(input, ctx): Promise<ToolResult<ReadFileOutput>> {
      const { real, inRoots } = await resolveFor(ctx, input.path, 'read');
      const ws = ctx.scope.workspace;
      const stat = await ws.lstat(real);
      if (!stat) throw new KodaError('fs.not_found', { params: { path: input.path } });
      if (stat.kind !== 'file') {
        throw new KodaError('tool.invalid_input', { detail: 'not a regular file' });
      }
      const bytes = await ws.readFile(real);
      if (looksBinary(bytes))
        throw new KodaError('tool.binary_file', { params: { path: input.path } });
      const sha256 = sha256Hex(bytes);
      deps.ledger.record(ctx.sessionId, real, stat.mtimeMs);
      const lines = new TextDecoder().decode(bytes).split('\n');
      if (lines.at(-1) === '') lines.pop();
      const start = input.offset_line - 1;
      const budget = FILE_BASE.maxResultTokens * 3.5 * 0.9;
      const taken: string[] = [];
      let chars = 0;
      for (let i = start; i < lines.length && taken.length < input.limit_lines; i += 1) {
        const line = lines[i] ?? '';
        if (taken.length > 0 && chars + line.length + 1 > budget) break;
        taken.push(line);
        chars += line.length + 1;
      }
      const next = start + taken.length;
      const output: ReadFileOutput = {
        path: input.path,
        content: taken.join('\n'),
        total_lines: lines.length,
        ...(next < lines.length ? { next_offset: next + 1 } : {}),
        mime: 'text/plain',
        sha256,
      };
      const outside = !inRoots || deps.taint.fileTainted(real, sha256);
      return {
        output,
        text: JSON.stringify(output),
        selfLimited: estimateTokens(JSON.stringify(output)) <= FILE_BASE.maxResultTokens,
        ...(outside ? { untrusted: { source: 'read_file', origin: real } } : {}),
      };
    },
  });
}

const ReadOutputInput = z
  .object({
    ref: z.string().regex(/^(blb|stp)_[0-9A-Za-z]{1,128}$/),
    offset: z.number().int().min(0).default(0),
    limit_bytes: z.number().int().min(1).max(64_000).default(32_000),
  })
  .strict();

/** Pages a stored result back byte-identical; keeps the source's `untrusted` mark (§5.5). */
export function readToolOutputTool(deps: FileToolDeps) {
  return defineTool<z.infer<typeof ReadOutputInput>, { text: string; next_offset?: number }>({
    ...FILE_BASE,
    name: 'read_tool_output',
    description:
      'Page through the full output of an earlier tool call whose result was truncated. ref is the blb_ id from the truncation notice (or the call id); offset and next_offset are byte offsets.',
    input: ReadOutputInput,
    classes: ['read'],
    taints: false,
    concurrency: 'parallel',
    maxResultTokens: 12_000,
    view: { kind: 'read', ...READ_LABEL, target: (i) => i.ref },
    async execute(input, ctx) {
      const { page, source } = await deps.results.pageRef(
        input.ref,
        ctx.sessionId,
        input.offset,
        input.limit_bytes,
      );
      const output = {
        text: page.text,
        ...(page.nextOffset !== null ? { next_offset: page.nextOffset } : {}),
      };
      const footer = page.nextOffset !== null ? `\n[next_offset: ${page.nextOffset}]` : '';
      return {
        output,
        text: `${page.text}${footer}`,
        selfLimited: true,
        ...(source.untrusted
          ? { untrusted: { source: source.toolName, origin: source.target } }
          : {}),
      };
    },
  });
}
