import * as z from 'zod';
import { KodaError } from '../../kernel';
import { parsed } from './parse';

/** Reads the answer of a tool of a vendor's MCP server (L17 §5.10.8). */

/** One read-only call as `system`. Answers the result as the server sent it. */
export type McpRead = (
  accountId: string,
  tool: string,
  args: Record<string, unknown>,
  signal: AbortSignal,
) => Promise<unknown>;

const LIMIT = 4 * 1024 * 1024;
const Result = z.object({
  isError: z.boolean().optional(),
  structuredContent: z.record(z.string(), z.unknown()).optional(),
  content: z.array(z.object({ type: z.string(), text: z.string().optional() })).default([]),
});

export function mcpReader(read: McpRead) {
  return async <T>(
    schema: z.ZodType<T>,
    accountId: string,
    tool: string,
    args: Record<string, unknown>,
    signal: AbortSignal,
  ): Promise<T> => {
    const { isError, structuredContent, content } = parsed(
      Result,
      await read(accountId, tool, args, signal),
    );
    // A tool says in words why it failed, so a missing issue looks like any other failure.
    if (isError) throw new KodaError('mcp.tool_error');
    if (structuredContent) return parsed(schema, structuredContent);
    const text = content.map((part) => part.text ?? '').join('\n');
    let value: unknown;
    try {
      value = text.length > LIMIT ? undefined : JSON.parse(text);
    } catch {
      value = undefined;
    }
    return parsed(schema, value);
  };
}
