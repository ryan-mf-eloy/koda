import { createHash } from 'node:crypto';
import { HistorySeedV1Schema } from '@koda/contracts/link/history';
import type { BundleModel, RunBundleV1 } from '@koda/contracts/link/run-bundle';
import { LINK_LIMITS } from '@koda/contracts/link/shared';
import { readFile } from 'node:fs/promises';
import { canonicalJson, KodaError } from '../../kernel';
import { createKeyedMutex } from '../../storage';
import type { HostRunsDeps } from './ports';
import { linkRun, openForDesktop, tombstoned } from './rows';

/**
 * `hostlink.runs.start` (L24b §5.15, §5.24). The desktop asks again until it has an answer, so the
 * name of the run decides: a run that is here is answered for, one that was stopped before it came
 * is refused, and only a new one begins. What the desktop decided and the run itself are one
 * transaction.
 */

/** The runs that nobody asked for just now, as the report of the desktop tells them apart. */
const WORK: ReadonlySet<string> = new Set(['automation', 'routine']);
const CHAIN: ReadonlySet<BundleModel['role']> = new Set(['primary', 'fallback']);

function digestsOf(bundle: RunBundleV1): string[] {
  const { seed } = bundle.session;
  return [
    ...bundle.run.input.attachments.map(({ blobId }) => blobId),
    ...bundle.skills.flatMap(({ instructions, files }) => [
      instructions,
      ...files.map(({ blobId }) => blobId),
    ]),
    ...(seed === 'none' ? [] : [seed.historyBlobId]),
  ];
}

export function createStart(deps: HostRunsDeps) {
  const { db, blobs, engine, snapshot } = deps;
  const turns = createKeyedMutex();

  async function historyOf({ session }: RunBundleV1) {
    if (session.seed === 'none') return undefined;
    const text = await readFile(blobs.pathOf(session.seed.historyBlobId), 'utf8');
    try {
      return HistorySeedV1Schema.parse(JSON.parse(text)).messages;
    } catch {
      throw new KodaError('rpc.invalid_input', { params: { field: 'seed' } });
    }
  }

  /** The models that this host can use, in the order of the desktop. */
  async function chainOf({ models }: RunBundleV1) {
    const asked = models.filter(({ role }) => CHAIN.has(role));
    const reached = await snapshot.reach(asked);
    const chain = asked.filter(({ modelId }) => reached.has(modelId));
    if (!chain.length) throw new KodaError('host.provider_unreachable');
    const lost = asked.filter(({ modelId }) => !reached.has(modelId));
    return { chain, unreachable: [...new Set(lost.map(({ modelId }) => modelId))] };
  }

  function refuse(bundle: RunBundleV1, bytes: number): void {
    if (bytes > LINK_LIMITS.bundleBytes) throw new KodaError('host.bundle_too_large');
    // Package D1 brings the command-line agents to a host with a Core.
    if (bundle.agent.runtime !== 'native') throw new KodaError('host.unsupported_operation');
    for (const id of digestsOf(bundle))
      if (blobs.info(id)?.status !== 'ok')
        throw new KodaError('blob.not_found', { params: { id } });
  }

  async function begin(bundle: RunBundleV1, sha256: string, text: string) {
    refuse(bundle, Buffer.byteLength(text));
    const { chain, unreachable } = await chainOf(bundle);
    const [messages, write] = await Promise.all([
      historyOf(bundle),
      snapshot.prepare(bundle, chain),
    ]);
    const { run, session, agent, guardrails } = bundle;
    const { conversationId, hostSessionId, nextOrd } = session;
    const { principal } = run;
    return db.write((tx) => {
      // The person may have stopped it while the models were asked.
      if (tombstoned(tx, run.id)) throw new KodaError('host.run_tombstoned');
      write(tx);
      const continues =
        messages && hostSessionId === null
          ? engine.given.seed(tx, { conversationId, messages, principal })
          : undefined;
      const { sessionId } = engine.given.start(tx, {
        ...{ runId: run.id, trigger: run.trigger, principal, unattended: run.unattended },
        ...{ purpose: WORK.has(run.trigger) ? 'automation' : 'chat', modeCap: null },
        instructionSource: run.instructionSource,
        ...{ chainDepth: 0, depth: 0, parentRunId: null, rootRunId: null, retryOfRunId: null },
        ...{ taskId: null, automationRunId: null, lenderRunId: null },
        ...{ conversationId, agentId: agent.id, sessionId: hostSessionId, input: run.input },
        ...(continues ? { continues } : {}),
        ...{ nextOrd, unreachable, taint: taintOf(guardrails.taint) },
      });
      openForDesktop(tx, sessionId);
      tx.conn
        .prepare(
          'update link_runs set bundle_json = ?, bundle_sha256 = ?, models_json = ? where run_id = ?',
        )
        .run(
          text,
          sha256,
          JSON.stringify(
            chain.map(({ role, modelId, credentialRef }) => ({ role, modelId, credentialRef })),
          ),
          run.id,
        );
      return sessionId;
    });
  }

  return ({ bundle }: { bundle: RunBundleV1 }) => {
    const text = canonicalJson(bundle);
    const bundleSha256 = createHash('sha256').update(text).digest('hex');
    return turns.run(bundle.run.id, async () => {
      const there = linkRun(db, bundle.run.id);
      if (there?.bundle_sha256)
        // The desktop compares the digest: a run of another bundle is not the one it asks for.
        return {
          hostSessionId: there.session_id,
          accepted: true as const,
          bundleSha256: there.bundle_sha256,
        };
      if (tombstoned(db, bundle.run.id)) throw new KodaError('host.run_tombstoned');
      const hostSessionId = await begin(bundle, bundleSha256, text);
      return { hostSessionId, accepted: true as const, bundleSha256 };
    });
  };
}

function taintOf({ state, sources }: RunBundleV1['guardrails']['taint']) {
  if (state === 'clean') return [];
  const named = sources.map(({ kind, ref }) => (ref ? `${kind}:${ref}` : kind));
  return (named.length ? named : ['desktop']).map((source) => ({ source, state }));
}
