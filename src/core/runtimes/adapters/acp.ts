import {
  ClientApp,
  ndJsonStream,
  PROTOCOL_VERSION,
  RequestError,
  type McpServer,
  type SessionConfigOption,
  type InitializeResponse,
  type LoadSessionResponse,
  type NewSessionResponse,
  type ClientContext,
} from '@agentclientprotocol/sdk';
import * as z from 'zod';
import { KodaError } from '../../kernel';
import { acpValues } from '../acp-options';
import { helper } from './config';
import { decode, signedOut } from './events';
import { MAX_FRAME } from './lines';
import type { Channel, Protocol } from './protocol';
import { record } from './usage';

function servers(c: Channel): McpServer[] {
  if (c.oneShot || !c.start.bridge) return [];
  const entry = helper(c.start, c.launch);
  if (!entry) throw new KodaError('runtime.helper_unavailable');
  return [{ name: 'koda', ...entry, env: [] }];
}

function select(c: Channel, category: string, values: string[]) {
  switch (category) {
    case 'mode': {
      const names = {
        ask: [],
        plan: ['plan'],
        'auto-edit': ['acceptEdits', 'auto'],
        'full-access': ['acceptEdits', 'auto', 'default'],
      };
      return names[c.start.permissionMode].find((val) => values.includes(val));
    }
    case 'model':
      return c.start.model.slug;
    case 'thought_level':
      return c.launch.effort ? c.start.model.effort : null;
    default:
      return;
  }
}

async function configure(
  c: Channel,
  agent: ClientContext,
  sessionId: string,
  options: SessionConfigOption[],
) {
  for (const opt of options) {
    if (opt.type !== 'select') continue;
    const values = acpValues.parse(opt.options);
    const value = select(c, opt.category ?? '', values);
    if (!value || value === opt.currentValue) continue;
    if (!values.includes(value)) throw new KodaError('runtime.blocked_by_policy');
    const updated = await agent.request('session/set_config_option', {
      sessionId,
      configId: opt.id,
      value,
    });
    if (!updated.configOptions.some((o) => o.id === opt.id && o.currentValue === value))
      throw new KodaError('runtime.blocked_by_policy');
  }
}

/** ACP reserves this code for "Authentication required". The message is vendor text. */
const isAuthRequired = (error: unknown) => error instanceof RequestError && error.code === -32000;

function connect(c: Channel) {
  const source = c.proc.output[Symbol.asyncIterator]();
  const input = new ReadableStream<Uint8Array>({
    async pull(stream) {
      const data = await source.next();
      if (data.done) stream.close();
      else stream.enqueue(data.value);
    },
  });
  const output = new WritableStream<Uint8Array>({
    write(chunk) {
      c.proc.write(chunk);
    },
  });
  const app = new ClientApp();
  app.onNotification('session/update', ({ params }) => {
    if (c.id !== params.sessionId) return;
    try {
      for (const event of decode('acp', params.update)) c.emit(event);
    } catch {
      c.fail();
    }
  });
  app.onRequest('session/request_permission', async ({ params }) => {
    const { toolCall, options } = params;
    const allow =
      !c.oneShot &&
      params.sessionId === c.id &&
      (await c.permit(toolCall.toolCallId, toolCall.kind ?? 'other', toolCall));
    const choice = options.find((o) => o.kind === (allow ? 'allow_once' : 'reject_once'));
    if (!choice || c.interrupted || params.sessionId !== c.id)
      return { outcome: { outcome: 'cancelled' as const } };
    return { outcome: { outcome: 'selected' as const, optionId: choice.optionId } };
  });
  const allowed = [
    'fs/read_text_file',
    'fs/write_text_file',
    'terminal/create',
    'terminal/output',
    'terminal/release',
    'terminal/wait_for_exit',
    'terminal/kill',
    'elicitation/create',
  ];
  app.onRequest('*', async ({ params, requestId, method }) => {
    if (!allowed.includes(method) || c.oneShot || record.parse(params).sessionId !== c.id)
      throw new KodaError('runtime.blocked_by_policy');
    if (method === 'elicitation/create')
      c.emit({ type: 'input.requested', requestId: String(requestId), schema: params });
    const result = await c.client(String(requestId), method, params);
    if (result === false || result === undefined) throw new KodaError('runtime.blocked_by_policy');
    return result;
  });
  return app.connect(ndJsonStream(output, input, { maxMessageBytes: MAX_FRAME }));
}

async function configureSession(
  c: Channel,
  agent: ClientContext,
  sessionId: string,
  session: NewSessionResponse | LoadSessionResponse,
) {
  await configure(c, agent, sessionId, session.configOptions ?? []);
  if (session.modes && !session.configOptions?.some((o) => o.category === 'mode')) {
    const modeId = select(
      c,
      'mode',
      session.modes.availableModes.map((m) => m.id),
    );
    if (modeId && modeId !== session.modes.currentModeId)
      await agent.request('session/set_mode', { sessionId, modeId });
  }
  const old = record.parse(session).models;
  if (
    old &&
    !session.configOptions?.some((o) => o.category === 'model') &&
    record.parse(old).currentModelId !== c.start.model.slug
  )
    await agent.request('session/set_model', { sessionId, modelId: c.start.model.slug });
}
export async function acp(c: Channel): Promise<Protocol> {
  const conn = connect(c);
  const agent = conn.agent;
  const capabilities = c.oneShot
    ? {}
    : {
        fs: { readTextFile: true, writeTextFile: true },
        terminal: true,
        elicitation: { form: {} },
      };
  const init = await agent.request<InitializeResponse>('initialize', {
    protocolVersion: PROTOCOL_VERSION,
    clientCapabilities: capabilities,
  });
  if (init.protocolVersion !== PROTOCOL_VERSION || (c.id && !init.agentCapabilities?.loadSession))
    throw new KodaError('runtime.version_unsupported');
  const args = { cwd: c.start.cwd, mcpServers: servers(c) };
  const session = await (
    c.id
      ? agent.request<LoadSessionResponse>('session/load', { ...args, sessionId: c.id })
      : agent.request<NewSessionResponse>('session/new', args)
  ).catch((error: unknown) => {
    throw isAuthRequired(error) ? new KodaError('provider.cli_signed_out') : error;
  });
  const sessionId = z
    .string()
    .min(1)
    .max(128)
    .parse(c.id ?? record.parse(session).sessionId);
  await configureSession(c, agent, sessionId, session);
  let first = true;
  return {
    id: sessionId,
    async send(message) {
      const text =
        first && c.start.instructions ? c.start.instructions + '\n\n' + message : message;
      first = false;
      void agent
        .request('session/prompt', { sessionId, prompt: [{ type: 'text', text }] })
        .then((r) => {
          const measured = record.parse(r).usage;
          if (measured) c.report(measured);
          c.complete(
            r.stopReason === 'end_turn'
              ? 'end'
              : r.stopReason === 'cancelled'
                ? 'interrupted'
                : r.stopReason === 'refusal'
                  ? 'refusal'
                  : 'max-steps',
          );
        })
        .catch((error: unknown) => {
          if (!isAuthRequired(error)) return c.fail();
          c.emit(signedOut());
          c.complete('error');
        });
    },
    async interrupt() {
      await agent.notify('session/cancel', { sessionId });
    },
    async close() {
      conn.close();
    },
  };
}
