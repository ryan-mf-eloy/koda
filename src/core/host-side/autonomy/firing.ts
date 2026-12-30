import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import type { Id } from '@koda/contracts/ids';
import {
  RunTemplateV1Schema,
  type BundleModel,
  type RunBundleV1,
  type RunTemplateV1,
} from '@koda/contracts/link/run-bundle';
import type { WriteTx } from '../../db';
import { canonicalJson, KodaError } from '../../kernel';
import type { RunStarted } from '../../work/automations';
import type { Gate } from './gate';
import type { AutonomyDeps, HeldInstall, HostFiring } from './ports';
import { underPolicy } from './policy';
import type { AutonomyState } from './state';

/**
 * A run that this host starts by itself (L24b §5.33.2). The installed template is a bundle without
 * a run, so the run gets its name, its words and the newest policy here and then takes the same way
 * as one that the desktop sent.
 */

const CHAIN: ReadonlySet<BundleModel['role']> = new Set(['primary', 'fallback']);
const OPEN = `select 1 from runs where conversation_id = ?
  and status not in ('completed', 'failed', 'cancelled') limit 1`;
/** What was prepared this long ago may no longer be what the policy says. */
const FRESH_MS = 60_000;

interface Ready {
  install: HeldInstall;
  template: RunTemplateV1;
  chain: BundleModel[];
  unreachable: string[];
  conversationId: string;
  opened: boolean;
  /** The policy that the writes below follow. */
  policyAt: number;
  at: number;
  write(tx: WriteTx): void;
}

export function createFiring(
  deps: AutonomyDeps,
  { state, gate, lend }: { state: AutonomyState; gate: Gate; lend(runId: string): void },
): HostFiring {
  const { db, clock, ids, snapshot, blobs, engine } = deps;
  const ready = new Map<string, Ready>();
  const conversationOf = db.conn
    .prepare('select run_conversation_id from automations where id = ?')
    .pluck();

  async function templateOf({ templateSha256 }: HeldInstall): Promise<RunTemplateV1 | undefined> {
    const id = `blb_${templateSha256 ?? ''}`;
    if (templateSha256 === null || blobs.info(id)?.status !== 'ok') return undefined;
    const bytes = await readFile(blobs.pathOf(id));
    if (createHash('sha256').update(bytes).digest('hex') !== templateSha256) return undefined;
    const template = RunTemplateV1Schema.safeParse(JSON.parse(bytes.toString('utf8')));
    if (!template.success || template.data.agent.runtime !== 'native') return undefined;
    const named = template.data.skills.flatMap(({ instructions, files }) => [
      instructions,
      ...files.map(({ blobId }) => blobId),
    ]);
    return named.every((blob) => blobs.info(blob)?.status === 'ok') ? template.data : undefined;
  }

  const bundleOf = (one: Pick<Ready, 'template' | 'conversationId'>, run: RunBundleV1['run']) => {
    const policy = state.get('policy');
    const session: RunBundleV1['session'] = {
      conversationId: one.conversationId as Id<'cnv'>,
      ...{ hostSessionId: null, seed: 'none', nextOrd: 1, autoCompact: 'inherit' },
    };
    return policy && underPolicy(one.template, { run, session }, policy);
  };

  return {
    async prepare(automationId) {
      ready.delete(automationId);
      const install = state.install(automationId);
      if (!install || !gate.fires(automationId)) return false;
      const template = await templateOf(install);
      if (!template) throw new KodaError('host.home_unreachable');
      const asked = template.models.filter(({ role }) => CHAIN.has(role));
      const reached = await snapshot.reach(asked);
      const chain = asked.filter(({ modelId }) => reached.has(modelId));
      if (!chain.length) return false;
      const known = conversationOf.get(automationId) as string | null | undefined;
      const conversationId = known ?? ids.next('cnv');
      const policyAt = state.get('policy')?.at ?? -1;
      const run: RunBundleV1['run'] = {
        ...{ id: ids.next('run'), trigger: 'automation', unattended: true },
        ...{ principal: 'system', instructionSource: 'owner' },
        input: { messageId: ids.next('msg'), author: 'system', blocks: [], attachments: [] },
      };
      const bundle = bundleOf({ template, conversationId }, run);
      if (!bundle) throw new KodaError('agent.not_found', { params: { id: template.agent.id } });
      const write = await snapshot.prepare(bundle, chain);
      const lost = asked.filter(({ modelId }) => !reached.has(modelId));
      ready.set(automationId, {
        ...{ install, template, chain, conversationId, policyAt, write, at: clock.now() },
        ...{ opened: known !== undefined && known !== null },
        unreachable: [...new Set(lost.map(({ modelId }) => modelId))],
      });
      return true;
    },

    open(tx, automationId) {
      const one = ready.get(automationId);
      if (!one) throw new KodaError('host.home_unreachable');
      one.write(tx);
      const origin = automationId.startsWith('rtn_') ? 'routine' : 'automation';
      tx.conn
        .prepare('update conversations set hidden = 1, origin = ?, automation_id = ? where id = ?')
        .run(origin, automationId, one.conversationId);
      return one.conversationId;
    },

    start(tx, request): RunStarted {
      const { automationId, automationRunId, conversationId } = request;
      const one = ready.get(automationId);
      ready.delete(automationId);
      const now = state.install(automationId);
      const waits = { status: 'refused', code: 'conversation.busy' } as const;
      // The desktop may have said something else while the models were asked. Then it starts over.
      if (!one || now?.generation !== one.install.generation || !gate.fires(automationId))
        return waits;
      if (state.get('policy')?.at !== one.policyAt || clock.now() - one.at > FRESH_MS) return waits;
      if (tx.conn.prepare(OPEN).get(conversationId)) return waits;
      const runId = ids.next('run');
      const input: RunBundleV1['run']['input'] = {
        ...{ messageId: ids.next('msg'), author: 'system', attachments: [] },
        blocks: [{ type: 'text', markdown: request.text }],
      };
      const run: RunBundleV1['run'] = {
        ...{ id: runId, trigger: request.trigger, principal: request.principal, input },
        ...{ instructionSource: request.instructionSource, unattended: true },
      };
      const bundle = bundleOf(one, run);
      if (!bundle) return { status: 'refused', code: 'agent.not_found' };
      one.write(tx);
      const { sessionId } = engine.given.start(tx, {
        ...{ runId, trigger: request.trigger, principal: request.principal, unattended: true },
        ...{ purpose: 'automation', instructionSource: request.instructionSource },
        modeCap: request.modeCap === null ? null : { mode: request.modeCap, from: 'origin' },
        ...{ chainDepth: request.chainDepth, depth: 0, parentRunId: null, rootRunId: null },
        ...{ retryOfRunId: null, taskId: null, automationRunId, lenderRunId: null },
        ...{ conversationId, agentId: one.template.agent.id, sessionId: null, input, nextOrd: 1 },
        ...{ unreachable: one.unreachable },
        taint: request.taint.map((source) => ({ source, state: 'tainted' as const })),
      });
      mark(tx, runId, one, bundle, automationRunId);
      tx.afterCommit(() => lend(runId));
      return { status: 'started', runId, sessionId, conversationId };
    },
  };
}

/** The header of the run says which install it belongs to and what fired it (L24b §5.16). */
function mark(
  tx: WriteTx,
  runId: string,
  { install, chain }: Pick<Ready, 'install' | 'chain'>,
  bundle: RunBundleV1,
  automationRunId: string,
): void {
  const text = canonicalJson(bundle);
  const models = chain.map(({ role, modelId, credentialRef }) => ({
    ...{ role, modelId, credentialRef },
  }));
  tx.conn
    .prepare(
      `update link_runs set kind = 'autonomous', install_id = ?, bundle_json = ?, bundle_sha256 = ?,
         models_json = ?,
         occurrence_key = (select occurrence_key from automation_runs where id = ?)
        where run_id = ?`,
    )
    .run(
      install.installId,
      text,
      createHash('sha256').update(text).digest('hex'),
      JSON.stringify(models),
      automationRunId,
      runId,
    );
}
