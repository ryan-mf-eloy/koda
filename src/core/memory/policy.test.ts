import { it, expect, afterEach, vi } from 'vitest';
import { migratedTestDb, seedToolRun } from '../db/testing';
import { createGuardrailsPolicy, type RunPolicyFacts } from '../guardrails';
import { createRedactor } from '../secrets';
import { proposalFixture } from './proposal-fixture';

const clean: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const f of clean.splice(0).reverse()) await f();
});

function setup() {
  const t = migratedTestDb(),
    run = seedToolRun(t);
  const h = proposalFixture(t, run, clean);
  const facts = (): RunPolicyFacts => ({
    ...run,
    rootRunId: run.runId,
    unattended: false,
    principal: 'local-desktop',
    instructionSource: 'owner',
    conversationMode: 'full-access',
    agentMode: 'full-access',
    agentMacValid: true,
    delegationCap: null,
    originModeCap: null,
    runtime: 'native',
    hostId: null,
    flags: { send: true, spend: true, delete: true, publish: true },
    restrictToOutputDir: true,
    outputDir: t.dir,
    extraDirs: [],
    worktree: null,
    repoRoot: null,
    tempDir: null,
  });
  const g = createGuardrailsPolicy({
    ...h.d,
    redactor: createRedactor(),
    covered: {
      unlocked: () => true,
      prepare: async () => null,
      sign: () => 'fixture',
      verify: () => true,
      apply: vi.fn(),
      revoke: vi.fn(),
    },
    machine: { home: t.dir, caseInsensitive: false, denylist: () => [], vaultUnlocked: () => true },
    env: {
      killEngaged: () => false,
      integrityCapped: () => false,
      storageFull: () => false,
      sandbox: () => ({
        required: true,
        active: true,
        allowUnsandboxed: false,
        acknowledged: true,
      }),
    },
    runs: { forRun: facts, forSession: facts, agentRuntime: () => 'native' },
    tools: {
      lookup: (name) =>
        name === 'remember'
          ? { classes: ['write'], dynamicClasses: false, persistence: 'memory' }
          : { classes: ['execute'], dynamicClasses: false },
    },
    shellTarget: 'posix',
    auditRetentionDays: () => 90,
  });
  h.d.taint = g.taint;
  t.db.conn.exec("UPDATE runs SET permission_mode='full-access'");
  const decide = (toolName: string) =>
    g.guardrails.decide({
      ...run,
      stepId: t.ids.next('stp'),
      toolName,
      classes: toolName === 'remember' ? ['write'] : ['execute'],
      argsDigest: 'd'.repeat(64),
      args: {},
    });
  return { ...h, g, decide };
}
it('L09 AC 21: knowledge exposure gates remember without tainting execute', async () => {
  const h = setup();
  h.t.db.write((tx) => h.g.taint.raise(h.run.sessionId, 'exposed', 'knowledge', tx));
  expect(h.decide('remember').reasonCodes).toContain('tainted_persistent');
  expect(h.decide('run_tests').reasonCodes).not.toContain('tainted_persistent');
  expect((await h.remember()).status).toBe('pending_approval');
  expect(h.g.taint.state(h.run.sessionId)).toBe('exposed');
});
it('L09 AC 50: a signed allow rule does not authorize pinning or an external instruction', async () => {
  const h = setup();
  await h.g.rules.create(
    { effect: 'allow', matcher: { kind: 'tool' }, toolName: 'remember' },
    'local-desktop',
  );
  expect(h.decide('remember').decision).toBe('allow');
  expect((await h.remember({ pin: true })).status).toBe('pending_approval');
  expect(h.last().reasonCodes).toEqual(['pin_request']);
  h.t.db.conn.exec("UPDATE runs SET instruction_source='external'");
  expect((await h.remember({ title: 'outside' })).status).toBe('pending_approval');
  expect(h.last().details.external).toBe(true);
});
