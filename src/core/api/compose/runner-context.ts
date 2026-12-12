import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { hostname, platform } from 'node:os';
import * as z from 'zod';
import { AutoCompactSchema, ConversationKindSchema } from '@koda/contracts/entities/conversation';
import { PermissionModeSchema } from '@koda/contracts/entities/common';
import { InstructionSourceSchema, RunTriggerSchema } from '@koda/contracts/entities/session';
import { TurnContextRefSchema } from '@koda/contracts/entities/context';
import type { AssemblerPorts, ContextRun, HistoryEntry, HistoryToolCall } from '../../context';
import type { GuardrailsPolicy } from '../../guardrails';
import type { Providers } from '../../providers';
import type { Secrets } from '../../secrets';
import type { Storage } from '../../storage';
import { wrapUntrusted, type ToolsModule } from '../../tools';
import type { Late } from './late';
import type { Kernel } from './types';

/**
 * The assembler's ports (L07 §5.1; X's `context.assembler(ports)`) over the real owners, for the
 * run driver (M3 breakdown §2.5 step 9): S's runs, messages and `turn.context` events, the agents
 * table, T's registry and envelope, G's visibility and taint, the providers directory, storage's
 * blobs and the secrets redactor. `results` holds what the model was sent for each tool call in
 * this process (T persists only a preview); after a restart the preview stands in.
 */

const STATUS = z.enum(['complete', 'stopped', 'failed', 'streaming', 'superseded', 'deleted']);
const BRANCH = z.enum(['current', 'rewound']);
const CALL_STATUS = z.enum([
  'done',
  'failed',
  'denied',
  'cancelled',
  'unknown',
  'skipped',
  'running',
  'pending',
  'awaiting_approval',
]);
const RESOLUTION = z.enum(['happened', 'run_again', 'skip']).nullable();

interface RunRow {
  id: string;
  session_id: string;
  conversation_id: string;
  agent_id: string;
  trigger: string;
  instruction_source: string;
  unattended: number;
  permission_mode: string;
  input_message_id: string | null;
  model_id: string;
  provider_connection_id: string;
  kind: string;
  auto_compact: string;
}

interface MessageRow {
  id: string;
  author_kind: string;
  run_id: string | null;
  text: string;
  status: string;
  branch: string;
}

interface CallRow {
  step_id: string;
  provider_call_id: string | null;
  tool_name: string;
  args_json: string;
  status: string;
  result_preview: string | null;
  resolution: string | null;
}

/** What the model was sent per tool step, in this process (bounded, oldest dropped first). */
export function resultCache(max = 2_048) {
  const map = new Map<string, string>();
  return {
    set(stepId: string, text: string) {
      map.set(stepId, text);
      while (map.size > max) {
        const oldest = map.keys().next();
        if (oldest.done) break;
        map.delete(oldest.value);
      }
    },
    get: (stepId: string) => map.get(stepId),
  };
}
export type ResultCache = ReturnType<typeof resultCache>;

const parseJson = (text: string): unknown => {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
};

export function assemblerPortsOf(
  k: Kernel,
  deps: {
    secrets: Secrets;
    storage: Storage;
    providers: Late<Providers>;
    policy: GuardrailsPolicy;
    tools: ToolsModule;
    results: ResultCache;
  },
): AssemblerPorts {
  const { db } = k;
  const runRow = db.conn.prepare(
    `select r.id, r.session_id, r.conversation_id, r.agent_id, r.trigger, r.instruction_source,
       r.unattended, r.permission_mode, r.input_message_id, r.model_id, r.provider_connection_id,
       c.kind, c.auto_compact
       from runs r join conversations c on c.id = r.conversation_id where r.id = ?`,
  );
  const agentRow = db.conn.prepare(
    `select a.name, a.role, a.max_output_tokens, a.output_dir, a.memory_enabled,
       a.compact_policy, a.instructions_version, v.text as instructions
       from agents a left join agent_instruction_versions v
         on v.agent_id = a.id and v.version = a.instructions_version
      where a.id = ?`,
  );
  const messageRows = db.conn.prepare(
    `select id, author_kind, run_id, text, status, branch from messages
      where session_id = ? and author_kind <> 'system' order by ord`,
  );
  const triggered = db.conn
    .prepare('select id from runs where input_message_id = ? order by queue_ord limit 1')
    .pluck();
  const callRows = db.conn.prepare(
    `select c.step_id, c.provider_call_id, c.tool_name, c.args_json, c.status, c.result_preview,
       c.resolution from steps s join tool_calls c on c.step_id = s.id
      where s.message_id = ? and s.kind = 'tool' order by s.ord`,
  );
  const turnEvent = db.conn
    .prepare(
      `select payload from session_events where run_id = ? and type = 'turn.context'
        order by seq desc limit 1`,
    )
    .pluck();
  const directory = () => deps.providers.get().directory;
  const setting = (key: string): unknown => k.settings.get(key);

  const toolCall = (row: CallRow): HistoryToolCall => ({
    stepId: row.step_id,
    providerCallId: row.provider_call_id,
    toolName: row.tool_name,
    args: parseJson(row.args_json),
    status: CALL_STATUS.parse(row.status),
    modelResult: deps.results.get(row.step_id) ?? row.result_preview,
    resolution: RESOLUTION.parse(row.resolution),
  });

  return {
    runs: {
      run(runId): ContextRun | undefined {
        const row = runRow.get(runId) as RunRow | undefined;
        if (!row) return undefined;
        const model = directory().model(row.model_id);
        const brand = directory().connection(row.provider_connection_id)?.brand ?? 'custom';
        return {
          runId: row.id,
          sessionId: row.session_id,
          conversationId: row.conversation_id,
          conversationKind: ConversationKindSchema.parse(row.kind),
          agentId: row.agent_id,
          trigger: RunTriggerSchema.parse(row.trigger),
          instructionSource: InstructionSourceSchema.parse(row.instruction_source),
          unattended: row.unattended === 1,
          permissionMode: PermissionModeSchema.parse(row.permission_mode),
          inputMessageId: row.input_message_id,
          runtime: 'native',
          modelId: row.model_id,
          modelSlug: model?.slug ?? row.model_id.slice(row.model_id.indexOf(':') + 1),
          providerBrand: brand,
          autoCompact: AutoCompactSchema.catch('inherit').parse(row.auto_compact),
          sessionTainted: deps.policy.taint.state(row.session_id) === 'tainted',
        };
      },
    },
    agents: {
      forAgent(agentId) {
        const row = agentRow.get(agentId) as
          | {
              name: string;
              role: string;
              max_output_tokens: number | null;
              output_dir: string;
              memory_enabled: number;
              compact_policy: string;
              instructions_version: number;
              instructions: string | null;
            }
          | undefined;
        if (!row) return undefined;
        const locale = setting('agentLocale');
        const userName = setting('profile.name');
        return {
          agentId,
          name: row.name,
          role: row.role,
          instructions: row.instructions ?? '',
          instructionsVersion: row.instructions_version,
          locale: typeof locale === 'string' ? locale : 'en',
          maxOutputTokens: row.max_output_tokens,
          outputDir: row.output_dir,
          memoryEnabled: row.memory_enabled === 1,
          compactPolicy: row.compact_policy === 'off' ? 'off' : 'auto',
          userName: typeof userName === 'string' ? userName : '',
        };
      },
    },
    environment: {
      forRun(run) {
        const agent = agentRow.get(run.agentId) as { output_dir: string } | undefined;
        return {
          os: platform(),
          shell: process.platform === 'win32' ? 'powershell' : 'bash',
          hostAlias: hostname(),
          workingDirectory: agent?.output_dir ?? null,
          branch: null,
          projectInstructions: null,
        };
      },
    },
    tools: {
      definitionsFor(runId, visible) {
        return deps.tools.registry.definitionsFor(runId, visible).map((view) => {
          const detail = deps.tools.registry.detail(view.name);
          return {
            name: view.name,
            description: detail.description,
            inputSchema: detail.inputSchema,
            group: view.group,
            origin: view.origin,
            originRef: view.originRef,
            effectiveClasses: view.effectiveClasses,
            deferred: view.deferred,
          };
        });
      },
    },
    guardrails: { visibleClasses: (runId) => deps.policy.guardrails.visibleClasses(runId) },
    profiles: { profileOf: (modelId) => directory().model(modelId)?.profile },
    messages: {
      history(sessionId) {
        const out: HistoryEntry[] = [];
        for (const row of messageRows.all(sessionId) as MessageRow[]) {
          const status = STATUS.parse(row.status);
          const branch = BRANCH.parse(row.branch);
          if (row.author_kind === 'user') {
            out.push({
              kind: 'user',
              messageId: row.id,
              triggeredRunId: (triggered.get(row.id) as string | undefined) ?? null,
              text: row.text,
              authorLabel: null,
              deliveredBy: null,
              status,
              branch,
            });
          } else {
            out.push({
              kind: 'assistant',
              messageId: row.id,
              runId: row.run_id,
              text: row.text,
              reasoning: null,
              toolCalls: (callRows.all(row.id) as CallRow[]).map(toolCall),
              status,
              branch,
            });
          }
        }
        return out;
      },
      text: (messageId) =>
        db.conn.prepare('select text from messages where id = ?').pluck().get(messageId) as
          string | undefined,
      replyToOf: (messageId) =>
        (db.conn.prepare('select reply_to_id from messages where id = ?').pluck().get(messageId) as
          string | null | undefined) ?? null,
      handoffSummary: () => null,
      triggerPayload: () => null,
    },
    turnContexts: {
      forRun(runId) {
        const payload = turnEvent.get(runId) as string | undefined;
        if (payload === undefined) return undefined;
        const parsed = TurnContextRefSchema.safeParse(parseJson(payload));
        return parsed.success ? parsed.data : undefined;
      },
      async put(runId, bytes) {
        const blob = await deps.storage.blobs.put(bytes, { kind: 'turn_context', id: runId });
        return { blobId: blob.id, sha256: blob.id.slice('blb_'.length) };
      },
      read(blobId) {
        try {
          return new Uint8Array(readFileSync(deps.storage.blobs.pathOf(blobId)));
        } catch {
          return undefined;
        }
      },
    },
    envelope: {
      wrap: (source, text) =>
        wrapUntrusted(text, { id: randomBytes(8).toString('hex'), source, origin: null }),
    },
    redactor: { redact: (text) => ({ text: deps.secrets.redactor.redact(text).text }) },
    timeZone: () => {
      const zone = setting('timezone');
      return typeof zone === 'string' ? zone : 'auto';
    },
  };
}
