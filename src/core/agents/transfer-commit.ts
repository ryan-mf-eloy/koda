import { isDeepStrictEqual } from 'node:util';
import { isId } from '@koda/contracts/ids';
import { AgentNameSchema } from '@koda/contracts/entities/agent';
import type { WriteTx } from '../db';
import { KodaError } from '../kernel';
import { assertRoomForAgents, ensureOutputDir, otherAgentDirs, requireAgent } from './context';
import { agentsRoot, pickOutputDir } from './folders';
import { defaultPermissions, insertAgent } from './insert';
import { invalid } from './package-format';
import { models, optOuts } from './package-review';
import type { AgentTransferService, TransferContext } from './transfer-ports';
import type { Stage } from './transfer-stage';
import type { Reviews } from './transfer-reviews';
import { agentOf } from './view';

type Commit = Parameters<AgentTransferService['importCommit']>[0];

function subset(items: string[], valid: Set<string>) {
  const values = new Set(items);
  if (values.size !== items.length || items.some((k) => !valid.has(k))) invalid();
  return values;
}

function decisions(s: Stage, input: Commit) {
  const agents = s.shown.skills;
  const names = new Set(agents.map((f) => f.name));
  if (names.size !== agents.length) invalid();
  const skills = subset(input.acceptSkills, names),
    trust = subset(input.trustScripts, skills);
  if (agents.some((f) => f.secretDetected && trust.has(f.name))) invalid();
  const indices = new Set(s.shown.memory.map((_, i) => String(i)));
  const accept =
    input.acceptMemory === 'all'
      ? indices
      : subset(input.acceptMemory === 'none' ? [] : input.acceptMemory, indices);
  const pin = subset(input.pinMemory, accept);
  return { skills, trust, memory: { accept: [...accept].map(Number), pin: [...pin].map(Number) } };
}

function insert(t: TransferContext, tx: WriteTx, s: Stage, name: string, root: string) {
  const { agents: ctx } = t;
  const { identity, mascot, brain, instructions, limits } = s.agent;
  if (!isDeepStrictEqual(s.models, models(t, s.agent))) invalid();
  if (!isDeepStrictEqual(s.disabled, optOuts(t, s.agent))) invalid();
  assertRoomForAgents(ctx);
  const outputDir = pickOutputDir(ctx.folders, root, name, otherAgentDirs(ctx));
  const id = insertAgent(
    ctx,
    tx,
    {
      ...identity,
      name,
      mascot,
      instructions,
      effort: brain.effort,
      providerId: s.models.primary?.providerId ?? null,
      modelId: s.models.primary?.modelId ?? null,
      author: 'import',
      origin: 'imported',
      originRef: s.id,
      outputDir,
      permissions: { ...defaultPermissions(ctx), mode: 'ask' },
      extra: {
        fallback_model_id: s.models.fallback?.modelId ?? null,
        temperature: brain.temperature,
        max_output_tokens: brain.maxOutputTokens,
        compact_policy: brain.autoCompact,
        memory_enabled: Number(brain.memoryEnabled),
        knowledge_auto_inject: Number(brain.knowledgeAutoInject),
        ...(limits.taskLimit === undefined ? {} : { task_limit: limits.taskLimit }),
        ...(limits.maxSteps === undefined ? {} : { max_steps_per_run: limits.maxSteps }),
        ...(limits.maxRunMinutes === undefined ? {} : { max_run_minutes: limits.maxRunMinutes }),
      },
    },
    'local-desktop',
  );
  return { id, outputDir };
}

function importKnowledge(t: TransferContext, tx: WriteTx, s: Stage, id: string) {
  const { knowledge } = t.agents;
  const links = s.shown.knowledge.filter((k) => k.origin === 'url');
  if (!s.refs.knowledge.size && !links.length) return;
  if (!knowledge) invalid();
  for (const [name, blob] of s.refs.knowledge) knowledge.importFile(tx, id, blob, name);
  for (const link of links) knowledge.importLink(tx, id, link.location);
}

function bind(
  t: TransferContext,
  tx: WriteTx,
  s: Stage,
  id: string,
  choice: ReturnType<typeof decisions>,
) {
  const { agents: ctx } = t;
  if (!isId('agt', id)) invalid();
  // Imported requests are inert. The absent row means off and needs no reservation.
  const tools = s.agent.tools.map((g) => ({ ...g, access: 'off' as const }));
  ctx.grants.plan(id, tools, 'local-desktop').apply(tx, null);
  for (const plan of s.refs.plans) {
    const name = plan.review.name;
    if (choice.skills.has(name))
      plan.commit(tx, { scope: 'agent', agentId: id }, choice.trust.has(name));
  }
  ctx.skills.setDisabled(tx, id, [...s.disabled.keys()]);
  if (s.shown.memory.length) {
    const result = ctx.memory?.importNotes(tx, id, s.shown.memory, choice.memory);
    if (!result || result.dropped || result.ids.length !== s.shown.memory.length) invalid();
  }
  importKnowledge(t, tx, s, id);
  if (s.histories)
    t.history.importStaged(
      tx,
      id,
      s.histories,
      (i, consume) => {
        const file = s.checks[i];
        if (!file || file.name !== 'conversations/' + i + '.json') invalid();
        s.tree.read(file, consume);
      },
      s.refs.copiedBlobs,
    );
  tx.afterCommit(() => t.domainBus.emit('agent.imported', { agentId: id }));
}

async function verify(s: Stage, reviews: Reviews, replayed = false) {
  try {
    if (replayed) s.tree.recheck(s.checks);
    else await s.tree.verify(s.checks);
    await s.refs.verify();
  } catch {
    reviews.discard(s);
    invalid();
  }
}

export async function commit(t: TransferContext, reviews: Reviews, input: Commit, client: string) {
  const { agents: ctx } = t;
  const staged = () => reviews.get(input.importId, client);
  const s = staged(),
    choice = decisions(s, input);
  const name = AgentNameSchema.safeParse(input.name);
  if (!name.success) throw new KodaError('rpc.invalid_input');
  const root = await agentsRoot(ctx.folders);
  await verify(s, reviews);
  const apply = () =>
    ctx.db.write((tx) => {
      // Another window may have committed, discarded or expired the review while hashing.
      if (staged() !== s) invalid();
      const result = insert(t, tx, s, name.data, root);
      bind(t, tx, s, result.id, choice);
      t.accounting.assertImportQuota(result.id);
      reviews.finish(tx, s, result.id);
      ctx.routines?.adopt(tx);
      const value = agentOf(requireAgent(ctx, result.id), ctx.views);
      // Each descriptor closes before the next conversation can be replayed.
      if (s.histories) s.tree.recheck(s.checks);
      return { ...result, value };
    });
  let result;
  try {
    result = apply();
  } catch (error) {
    // An external change during replay must discard the stage after the transaction rolls back.
    if (s.histories) await verify(s, reviews, true);
    throw error;
  }
  ensureOutputDir(ctx, ctx.covered?.storage(result.id).outputDir ?? result.outputDir, result.id);
  return { value: result.value, changeSeq: ctx.feed.head() };
}
