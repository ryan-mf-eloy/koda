import type { CreateSessionOptions, ResumeSessionOptions } from '@microsoft/copilot-sdk';
import * as z from 'zod';
import { KodaError } from '../../kernel';
import { helper } from './config';
import { decode } from './events';
import { lines } from './lines';
import type { Channel, Protocol } from './protocol';
import { record } from './usage';

async function endpoint(c: Channel) {
  const output = lines(c.proc.output);
  for (;;) {
    const next = await output.next();
    if (next.done) throw new KodaError('runtime.process_exited');
    const match = /\blistening on port (\d+)\s*$/i.exec(next.value);
    if (!match) continue;
    const port = z.coerce.number().int().positive().max(65535).parse(match[1]);
    void (async () => {
      for await (const _ of output) {
        /* Keep the diagnostics pipe drained. */
      }
    })().catch(c.fail);
    if (c.start.drive === 'local') return { port, close: async () => {} };
    if (!c.deps.forwardCopilot) throw new KodaError('runtime.bridge_forward_refused');
    return c.deps.forwardCopilot(c.start, port);
  }
}

function settings(c: Channel): CreateSessionOptions & ResumeSessionOptions {
  const s = c.start;
  const bridge = c.oneShot ? null : helper(s, c.launch);
  if (!c.oneShot && s.bridge && !bridge) throw new KodaError('runtime.helper_unavailable');
  return {
    model: s.model.slug,
    workingDirectory: s.cwd,
    enableConfigDiscovery: false,
    ...(c.launch.effort && s.model.effort
      ? { inference: { reasoningEffort: s.model.effort } }
      : {}),
    systemMessage: { mode: 'append', content: s.instructions },
    mcp: { servers: bridge ? { koda: { ...bridge, type: 'stdio', tools: ['*'] } } : {} },
    ...(c.oneShot ? { tools: { availableTools: [] } } : {}),
    permissions: {
      async onRequest(request, invocation) {
        const raw = record.parse(request);
        const name = z.string().parse(raw.kind);
        const id = z.string().parse(raw.toolCallId ?? invocation.requestId ?? c.deps.uuid());
        if (!c.oneShot && invocation.sessionId === c.id && (await c.permit(id, name, request)))
          return { kind: 'approve-once' };
        return { kind: 'user-not-available' };
      },
    },
    events: {
      streaming: true,
      onEvent(event) {
        try {
          if (event.type === 'session.idle') c.complete('end');
          else if (event.type === 'session.error') c.fail();
          else if (event.type === 'assistant.usage') c.report(event.data);
          else for (const e of decode('copilot', event)) c.emit(e);
        } catch {
          c.fail();
        }
      },
    },
  };
}

export async function copilot(c: Channel, connectionToken: string): Promise<Protocol> {
  const { CopilotClient, RuntimeConnection } = await import('@microsoft/copilot-sdk');
  const link = await endpoint(c);
  const sdk = new CopilotClient({
    mode: c.oneShot ? 'empty' : 'coding-agent',
    runtime: RuntimeConnection.forTcp('127.0.0.1', link.port, { connectionToken }),
  });
  const release = () => sdk.forceStop().finally(() => link.close());
  try {
    await sdk.start();
    const config = settings(c);
    const session = c.id ? await sdk.resumeSession(c.id, config) : await sdk.createSession(config);
    return {
      id: session.sessionId,
      async send(prompt) {
        await session.send(prompt);
      },
      interrupt: () => session.abort(),
      async close() {
        try {
          await session.disconnect();
          if (c.oneShot) await sdk.deleteSession(session.sessionId);
        } finally {
          await release();
        }
      },
    };
  } catch (e) {
    await release();
    throw e;
  }
}
