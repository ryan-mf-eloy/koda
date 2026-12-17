import type { Buffer } from 'node:buffer';
import { open, lstat, unlink } from 'node:fs/promises';
import { Server, createMcpHandler, PROTOCOL_VERSION_META_KEY } from '@modelcontextprotocol/server';
import * as z from 'zod';
import { KodaError, type Clock } from '../../kernel';
import { listenRuntimeBridge } from '../../provider-net';
import type { ExternalStart, ExternalTurn } from '../ports';
import { canonicalJson, toolDigest, type ModelToolDefinition } from '../../tools';
import type { RuntimeMediation } from './mediation';

type Active = { start: ExternalStart; turn: ExternalTurn; pid: number };
export interface BridgeDeps {
  clock: Clock;
  random(n: number): Buffer;
  sessionId: string;
  processId: string;
  namespace?: string;
  mediation: RuntimeMediation;
  active(): Active | null;
  startup?(): { start: ExternalStart; tools: readonly ModelToolDefinition[] } | null;
  rejected(count: number): void;
  crossSession(): void;
  tokenFile?: string;
  socket?: string;
  helper?: boolean;
}
const failed = () => new KodaError('runtime.hook_unreachable');
const tool = z.string().min(1).max(128);
const args = z.record(z.string(), z.unknown());
const hook = z.object({
  hook_event_name: z.literal('PreToolUse').optional(),
  tool_name: tool,
  tool_input: args,
  tool_use_id: tool.optional(),
});
const rpc = z.object({
  jsonrpc: z.literal('2.0'),
  id: z.union([z.string().max(128), z.int()]).optional(),
  method: z.enum([
    'initialize',
    'server/discover',
    'notifications/initialized',
    'ping',
    'tools/list',
    'tools/call',
  ]),
  params: args.optional(),
});
function mcpHeaders({ params, method }: z.output<typeof rpc>) {
  const headers = new Headers({
    'content-type': 'application/json',
    accept: 'application/json, text/event-stream',
  });
  const version = args.safeParse(params?._meta).data?.[PROTOCOL_VERSION_META_KEY];
  if (version !== undefined) {
    headers.set(
      'mcp-protocol-version',
      z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/)
        .parse(version),
    );
    headers.set('mcp-method', method);
    if (method === 'tools/call')
      headers.set(
        'mcp-name',
        z
          .string()
          .regex(/^[A-Za-z0-9_.-]{1,128}$/)
          .parse(params?.name),
      );
  }
  return headers;
}
const approve = z.object({ tool_name: tool, input: args, tool_use_id: tool.optional() });
function current(d: BridgeDeps, a: Active | null): a is Active {
  const live = d.active();
  return (
    !!a &&
    a.start.sessionId === d.sessionId &&
    live?.start === a.start &&
    live.turn === a.turn &&
    live.pid === a.pid &&
    !a.start.signal.aborted &&
    !a.turn.signal.aborted
  );
}
function dispatch(d: BridgeDeps) {
  let owner: Pick<Active, 'start' | 'pid'> | undefined;
  function bound(): Active | null {
    const live = d.active();
    if (!live || !Number.isSafeInteger(live.pid) || live.pid < 1 || !current(d, live)) return null;
    owner ??= { start: live.start, pid: live.pid };
    return owner.start === live.start && owner.pid === live.pid ? live : null;
  }
  let sequence = 0;
  return async (path: string, value: unknown, signal: AbortSignal) => {
    const a = bound();
    const callId = () => 'bridge-' + ++sequence;
    async function check(phase: 'hook' | 'prompt', tool: string, input: unknown, id?: string) {
      if (
        !current(d, a) ||
        signal.aborted ||
        a.start.installation !== 'claude-cli' ||
        tool === 'mcp__koda__approve'
      )
        return false;
      const ok = await d.mediation[phase](
        a.start,
        a.turn,
        { pid: a.pid, callId: id ?? toolDigest(canonicalJson([tool, input])), tool, input },
        signal,
      );
      return current(d, a) && !signal.aborted ? ok : false;
    }
    if (path === '/pre-tool-use') {
      const h = hook.parse(value);
      const allow = await check('hook', h.tool_name, h.tool_input, h.tool_use_id);
      return JSON.stringify({
        hookSpecificOutput: {
          hookEventName: 'PreToolUse',
          permissionDecision: allow === 'ask' ? 'ask' : allow ? 'allow' : 'deny',
        },
      });
    }
    const message = rpc.parse(value);
    const handler = createMcpHandler(
      () => {
        const server = new Server(
          { name: 'koda', version: '1.0.0' },
          { capabilities: { tools: {} } },
        );
        server.setRequestHandler('tools/list', () => {
          const source = current(d, a)
            ? { start: a.start, tools: d.mediation.tools(a.start, a.turn, a.pid) }
            : !a && !owner
              ? d.startup?.()
              : null;
          if (!source || source.start.sessionId !== d.sessionId || source.start.signal.aborted)
            return { tools: [] };
          const tools = source.tools
            .filter((t) => t.name !== 'approve')
            .map(({ name, description, inputSchema }) => ({
              name,
              description,
              inputSchema: { ...inputSchema, type: 'object' as const },
            }));
          if (source.start.installation === 'claude-cli')
            tools.push({
              name: 'approve',
              description: 'Koda permission request',
              inputSchema: { ...z.toJSONSchema(approve), type: 'object' },
            });
          return { tools };
        });
        server.setRequestHandler('tools/call', async ({ params }) => {
          try {
            if (!current(d, a)) throw failed();
            const { name, arguments: input = {} } = params;
            let text: string;
            if (name === 'approve') {
              const p = approve.parse(input);
              const allow = (await check('prompt', p.tool_name, p.input, p.tool_use_id)) === true;
              text = JSON.stringify(
                allow
                  ? { behavior: 'allow', updatedInput: p.input }
                  : { behavior: 'deny', message: 'runtime.blocked_by_policy' },
              );
            } else {
              text = await d.mediation.call(
                a.start,
                a.turn,
                { pid: a.pid, callId: callId(), tool: name, input },
                signal,
              );
            }
            if (!current(d, a) || signal.aborted) throw failed();
            return { content: [{ type: 'text' as const, text }] };
          } catch {
            return {
              isError: true,
              content: [{ type: 'text' as const, text: 'runtime.blocked_by_policy' }],
            };
          }
        });
        return server;
      },
      { logger: {}, responseMode: 'json' },
    );
    try {
      const response = await handler.fetch(
        new Request('http://127.0.0.1/mcp', {
          method: 'POST',
          headers: mcpHeaders(message),
          body: JSON.stringify(message),
          signal,
        }),
      );
      if (!response.ok) throw failed();
      const text = await response.text();
      if (!text) return '';
      if (!response.headers.get('content-type')?.includes('text/event-stream')) return text;
      const line = text.split(/\r?\n/).find((l) => l.startsWith('data:'));
      if (!line) throw failed();
      return line.slice(5).trim();
    } finally {
      await handler.close();
    }
  };
}
async function privateFile(path: string, token: string) {
  const handle = await open(path, 'wx', 0o600);
  const original = await handle.stat();
  async function remove() {
    const current = await lstat(path).catch(() => null);
    if (current && current.ino === original.ino && current.dev === original.dev) await unlink(path);
  }
  try {
    await handle.writeFile(token);
  } catch {
    await handle.close();
    await remove();
    throw failed();
  }
  await handle.close();
  return remove;
}
export async function openRuntimeBridge(d: BridgeDeps) {
  const listener = await listenRuntimeBridge({
    ...d,
    helper: !!(d.helper || d.tokenFile),
    handle: dispatch(d),
  });
  try {
    const args = d.socket ? ['--socket', d.socket] : ['--port', String(listener.port)];
    const env: Record<string, string> = {};
    let remove: (() => Promise<void>) | undefined;
    if (d.tokenFile) {
      remove = await privateFile(d.tokenFile, listener.token);
      args.push('--token-file', d.tokenFile);
    } else env.KODA_BRIDGE_TOKEN = listener.token;
    let cleanup: Promise<void> | undefined;
    return {
      spec: { url: listener.url, tokenFile: d.tokenFile ?? null },
      env,
      args,
      close: () => (cleanup ??= listener.close().finally(remove)),
    };
  } catch {
    await listener.close();
    throw failed();
  }
}
