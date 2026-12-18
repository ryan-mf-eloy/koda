import { expect, it, vi } from 'vitest';
import { accessFixture } from '../../../../test/fixtures/m6-runtime-access';
import type { Conversation } from '@koda/contracts/entities/conversation';
import { buildContext } from './context';
import { assemblerPortsOf } from './runner-context';
import type { Kernel } from './types';

it('L07 AC 20: only the selected active session offers runtime compaction and synced commands', async () => {
  const h = await accessFixture();
  const { conversationId, agentId, sessionId } = h.request;
  const sync = vi.fn(() => false),
    supports = vi.fn(() => false);
  const conversation: Pick<Conversation, 'id' | 'leadAgentId' | 'origin'> = {
    id: conversationId,
    leadAgentId: agentId,
    origin: 'user',
  };
  const skills = vi.fn(() => [
    { id: h.ids.next('skl'), name: 'deploy', description: 'Deploy', version: 1 },
  ]);
  const deps = {
    engine: { get: () => ({ service: { get: () => conversation } }) },
    skills,
    skillsSynced: sync,
    supportsCompact: supports,
    profileOf: (id: string) => h.providers.directory.model(id)?.profile,
  };
  const context = buildContext(h, deps);
  const names = () => context.facade.slashCommands({ conversationId }).map((x) => x.name);
  expect(names()).not.toContain('/compact');
  expect(names()).not.toContain('/deploy');
  expect(supports).toHaveBeenCalledWith('codex', sessionId);
  expect(sync).toHaveBeenCalledWith({
    runtime: 'codex',
    agentId,
    sessionId,
    hostId: null,
    external: false,
  });
  sync.mockReturnValue(true);
  supports.mockReturnValue(true);
  expect(names()).toEqual(expect.arrayContaining(['/compact', '/deploy']));
  h.db.conn
    .prepare('update conversations set active_session_id=null where id=?')
    .run(conversationId);
  expect(names()).not.toContain('/deploy');
  expect(names()).not.toContain('/compact');
});
it('L07 AC 21: the assembler uses the dispatched runtime even after the model profile changes', async () => {
  const h = await accessFixture();
  const { db, ids, request: r } = h;
  const id = ids.next('run');
  db.conn
    .prepare(
      `insert into runs (id,session_id,conversation_id,agent_id,trigger,initiating_principal,queue_ord,runtime,
     model_id,provider_connection_id,effort,permission_mode,root_run_id,queued_at,updated_at)
     values (?,?,?,?,'user','local-desktop',1,'acp',?,?,'medium','ask',?,0,0)`,
    )
    .run(id, r.sessionId, r.conversationId, r.agentId, r.modelId, r.connectionId, id);
  const deps = {
    providers: { get: () => h.providers },
    policy: { taint: { state: () => 'clean' } },
  };
  const ports = assemblerPortsOf(
    h as unknown as Kernel,
    deps as unknown as Parameters<typeof assemblerPortsOf>[1],
  );
  expect(h.providers.directory.model(r.modelId)?.profile.runtime).toBe('codex');
  expect(ports.runs.run(id)?.runtime).toBe('acp');
  db.conn.prepare("update runs set runtime='native' where id=?").run(id);
  expect(ports.runs.run(id)?.runtime).toBe('native');
});
