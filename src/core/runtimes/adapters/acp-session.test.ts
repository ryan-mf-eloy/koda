import { expect, it, onTestFinished } from 'vitest';
import { all, fixture } from './fixture';
import { createExternalRuntimes } from './index';

type Reply = { result: unknown } | { error: { code: number; message: string } };
type Answer = (method: string, params: Record<string, unknown>) => Reply | undefined;

/** An ACP peer that answers each request from a table. */
function agent(answer: Answer) {
  const f = fixture();
  const [peer] = f.peers;
  f.launch.helper = { command: 'koda-hook', args: ['--socket', 'bridge.sock'] };
  f.launch.argv = ['agent'];
  f.launch.mediation = 'acp';
  f.start.installation = 'grok';
  const calls: [string, unknown][] = [];
  peer.input.mockImplementation((message) => {
    const { id, method, params } = message as {
      id: number;
      method: string;
      params: Record<string, unknown>;
    };
    if (method === 'initialize')
      return void peer.emit({
        jsonrpc: '2.0',
        id,
        result: { protocolVersion: 1, agentCapabilities: {}, authMethods: [] },
      });
    calls.push([method, params.value ?? params.modelId ?? params.modeId]);
    peer.emit({ jsonrpc: '2.0', id, ...(answer(method, params) ?? { result: {} }) });
  });
  const registry = createExternalRuntimes(f.deps);
  onTestFinished(() => registry.close());
  return { ...f, calls, runtime: registry.select('grok') };
}
const signIn = { error: { code: -32000, message: 'private diagnostics' } };

it('L05 §5.4 R4065: an ACP agent that asks for sign-in during a turn reports a signed-out login', async () => {
  const { runtime, start, turn } = agent((method) =>
    method === 'session/prompt' ? signIn : { result: { sessionId: 'sid' } },
  );
  const handle = await runtime.start(start);
  await runtime.send(handle, turn);
  const events = await all(runtime.events(handle));
  expect(events).toMatchObject([
    { type: 'turn.started' },
    { type: 'runtime.error', error: { code: 'provider.cli_signed_out' } },
    { type: 'turn.completed', stopReason: 'error' },
  ]);
  expect(JSON.stringify(events)).not.toContain('private diagnostics');
});

it('L05 §5.4 R4065: an ACP agent that asks for sign-in to open a session is signed out', async () => {
  const { runtime, start } = agent(() => signIn);
  await expect(runtime.start(start)).rejects.toMatchObject({ code: 'provider.cli_signed_out' });
});

it('L05 §5.4 R4065: another ACP request error stays a protocol failure', async () => {
  const { runtime, start } = agent(() => ({ error: { code: -32603, message: 'Internal' } }));
  await expect(runtime.start(start)).rejects.toMatchObject({ code: 'runtime.protocol_error' });
});
