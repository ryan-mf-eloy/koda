import type { ContextCategoryId, TurnContextRef } from '@koda/contracts/entities/context';
import { blobIdOf, runIdOf, turnCategories } from './refs';
import type { Clock } from '../../kernel';
import { KodaError } from '../../kernel';
import type {
  AgentPrompts,
  AssembledTurn,
  ContextAssembler,
  ContextRun,
  ContextTools,
  Envelope,
  EnvironmentRead,
  MessagesRead,
  ModelProfiles,
  RunsRead,
  TextRedactor,
  TurnContextStore,
  VisibleClasses,
} from '../ports';
import { KODA_PROMPT_VERSION } from '../prompts/version';
import { familyOfBrand, type CalibrationStore } from '../tokens/calibration';
import { calibrate, sumOf } from '../tokens/categories';
import { sha256Hex, type EstimateCaches } from '../tokens/estimates';
import type { StepEstimates } from '../tokens/step-estimates';
import { resolveAutoCompact, writeSnapshot } from '../tokens/snapshot-row';
import { bufferTokensFor, limitTokensOf, outputReserveOf } from '../tokens/thresholds';
import type { Db } from '../../db';
import { placeCache } from './cache';
import { checkFits } from './checks';
import { decodeFrozen, encodeFrozen, FROZEN_VERSION, type FrozenDoc } from './frozen';
import { convertHistory } from './history';
import type { PromptMessage } from './prompt';
import { systemSections, toolSections, toolText } from './sections';
import { buildPreamble, buildTurnContext } from './turn-context';

/**
 * The assembler (L07 §5.1): builds or reads the run's frozen document (sections 1–11 and 13),
 * converts the history, places cache breakpoints, applies the hard checks of §6
 * (`context.prefix_too_large`, `context.window_exceeded`) and writes the `estimate` snapshot.
 */

export interface AssemblerDeps {
  db: Db;
  clock: Clock;
  runs: RunsRead;
  agents: AgentPrompts;
  environment: EnvironmentRead;
  tools: ContextTools;
  guardrails: VisibleClasses;
  profiles: ModelProfiles;
  messages: MessagesRead;
  turnContexts: TurnContextStore;
  envelope: Envelope;
  redactor: TextRedactor;
  caches: EstimateCaches;
  calibration: CalibrationStore;
  steps: StepEstimates;
  /** The workspace `timezone` setting (L26 §5.5): `auto` or an IANA zone. */
  timeZone: () => string;
}

const FILE_TOOL_GROUP = 'files';

export function createAssembler(deps: AssemblerDeps): ContextAssembler {
  const freeze = async (run: ContextRun): Promise<FrozenDoc> => {
    const agent = deps.agents.forAgent(run.agentId);
    if (!agent) throw new KodaError('agent.not_found', { detail: run.agentId });
    const defs = deps.tools.definitionsFor(run.runId, deps.guardrails.visibleClasses(run.runId));
    const { tools, deferred } = toolSections(defs);
    const fileTools = defs.some((d) => !d.deferred && d.group === FILE_TOOL_GROUP);
    const env = deps.environment.forRun(run);
    const redact = (text: string) => deps.redactor.redact(text).text;
    const system = systemSections({ run, agent, env, fileTools }).map((s) => ({
      ...s,
      text: redact(s.text),
    }));
    const preamble = buildPreamble({ run, messages: deps.messages, envelope: deps.envelope });
    const turn = buildTurnContext({
      run,
      now: deps.clock.now(),
      timeZone: deps.timeZone(),
      messages: deps.messages,
      envelope: deps.envelope,
    });
    return {
      v: FROZEN_VERSION,
      promptVersion: KODA_PROMPT_VERSION,
      tools,
      system,
      preamble: preamble === null ? null : redact(preamble),
      turn: redact(turn),
      deferred,
    };
  };

  /** The run's document: the stored blob, else a new one written now (the first call). */
  const frozenFor = async (run: ContextRun) => {
    const ref = deps.turnContexts.forRun(run.runId);
    if (ref) {
      const bytes = deps.turnContexts.read(ref.blobId);
      const doc = bytes ? decodeFrozen(bytes) : undefined;
      if (doc) return { doc, blobId: ref.blobId, sha256: ref.sha256, fresh: false };
    }
    const bytes = encodeFrozen(await freeze(run));
    const doc = decodeFrozen(bytes);
    if (!doc) throw new KodaError('core.internal', { detail: 'frozen turn context did not parse' });
    const put = await deps.turnContexts.put(run.runId, bytes);
    return { doc, blobId: put.blobId, sha256: put.sha256, fresh: true };
  };

  const turnOf = (runId: string): string | 'missing' | null => {
    const ref = deps.turnContexts.forRun(runId);
    if (!ref) return null;
    const bytes = deps.turnContexts.read(ref.blobId);
    const doc = bytes ? decodeFrozen(bytes) : undefined;
    return doc ? doc.turn : 'missing';
  };

  return {
    async assemble(runId, stepId): Promise<AssembledTurn> {
      const run = deps.runs.run(runId);
      if (!run) throw new KodaError('run.not_found', { detail: runId });
      const profile = deps.profiles.profileOf(run.modelId);
      if (!profile) throw new KodaError('model.unavailable', { detail: run.modelId });
      const agent = deps.agents.forAgent(run.agentId);
      const frozen = await frozenFor(run);
      const { doc } = frozen;

      const raw: Partial<Record<ContextCategoryId, number>> = {};
      const add = (id: ContextCategoryId, n: number) => {
        raw[id] = (raw[id] ?? 0) + n;
      };
      for (const tool of doc.tools) add(tool.category, deps.caches.section(toolText(tool)));
      const prefix: PromptMessage[] = doc.system.map((s) => {
        add(s.category, deps.caches.section(s.text));
        return { role: 'system', content: s.text };
      });
      const prefixRaw = sumOf(raw);
      const prefixCategories = { ...raw };
      const head: PromptMessage[] = [...prefix];
      if (doc.preamble !== null) {
        head.push({ role: 'user', content: [{ type: 'text', text: doc.preamble }] });
        add('messages', deps.caches.section(doc.preamble));
      }
      const history = convertHistory({
        entries: deps.messages.history(run.sessionId),
        currentRunId: run.runId,
        currentInputMessageId: run.inputMessageId,
        currentTurn: doc.turn,
        turnOf,
        providerBrand: run.providerBrand,
        envelope: deps.envelope,
        count: (text, messageId) =>
          messageId === undefined
            ? deps.caches.section(text)
            : deps.caches.message(messageId, text),
      });
      for (const [id, n] of Object.entries(history.categories) as [ContextCategoryId, number][]) {
        add(id, n);
      }
      const messages = [...head, ...history.messages];
      const prefixHash = sha256Hex(JSON.stringify({ tools: doc.tools, system: doc.system }));

      const family = familyOfBrand(run.providerBrand);
      const ratio = deps.calibration.ratio(run.modelSlug, family);
      const categories = calibrate(raw, ratio);
      const rawTokens = sumOf(raw);
      const estimateTokens = sumOf(categories);
      const turnTokens = Math.round(deps.caches.section(doc.turn) * ratio);
      const limit = { profile, agentMaxOutputTokens: agent?.maxOutputTokens ?? null };
      const limitTokens = limitTokensOf(limit);
      checkFits({
        limitTokens,
        prefixTokens: Math.round(prefixRaw * ratio),
        prefixCategories: calibrate(prefixCategories, ratio),
        totalTokens: estimateTokens,
      });

      const cached = placeCache({
        messages,
        placement: {
          bp1: prefix.length - 1,
          bp2: doc.preamble === null ? -1 : head.length - 1,
          bp3: history.turnIndex > 0 ? head.length + history.turnIndex - 1 : -1,
        },
        profile,
        providerBrand: run.providerBrand,
        agentId: run.agentId,
        prefixHash,
      });

      deps.steps.noteInput(stepId, estimateTokens);
      // Not parsed with `TurnContextRefSchema`: its `blobId` is `idSchema('blb')` (a ULID), while
      // blob ids are `blb_<sha256>` (`BlobIdSchema`); the contract fix is requested in the report.
      const turnContext: TurnContextRef = {
        runId: runIdOf(run.runId),
        blobId: blobIdOf(frozen.blobId),
        sha256: frozen.sha256,
        tokens: turnTokens,
        categories: turnCategories(turnTokens),
      };
      writeSnapshot(deps, {
        sessionId: run.sessionId,
        modelId: run.modelId,
        limitTokens,
        autoCompact: resolveAutoCompact(run.autoCompact, agent?.compactPolicy ?? 'auto'),
        bufferTokens: bufferTokensFor(limitTokens, outputReserveOf(limit)),
        categories,
        deferred: doc.deferred,
        source: 'estimate',
        asOfSeq: 0,
      });

      return {
        turnContextBlobId: frozen.blobId,
        estimateTokens,
        rawTokens,
        categories,
        fresh: frozen.fresh,
        turnContext,
        request: {
          tools: doc.tools.map((t) => ({
            name: t.name,
            description: t.description,
            inputSchema: t.inputSchema,
          })),
          messages: cached.messages,
          providerOptions: cached.providerOptions,
          breakpoints: cached.breakpoints,
          prefixHash,
        },
      };
    },
  };
}
