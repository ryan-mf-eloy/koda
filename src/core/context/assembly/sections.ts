import { runtimeRoot } from '../compaction/runtime';
import type { DeferredContext } from '@koda/contracts/entities/context';
import type {
  AgentPromptInfo,
  ContextRun,
  ContextToolDefinition,
  EnvironmentFacts,
} from '../ports';
import { fill, renderKodaPrompt } from '../prompts/koda-prompt';
import * as T from '../prompts/templates';
import { o200kCount, truncateToTokens } from '../tokens/tokenizer';
import type { FrozenSystem, FrozenTool } from './frozen';

/**
 * Sections 1–9 of L07 §5.1, built once per run at its first model call. At M3 sections 7
 * (integration and MCP instructions, L15/L16), 8 (skills index, L12) and 9 (sub-agents, L19) have
 * no producer yet and are empty; they keep their slots so the order never changes.
 */

export const PROJECT_INSTRUCTIONS_MAX_TOKENS = 8_000;

/** Sections 1 and 2: the sent definitions, built-in first, in the registry's order. */
export function toolSections(defs: readonly ContextToolDefinition[]): {
  tools: FrozenTool[];
  deferred: DeferredContext[];
} {
  const sent = defs.filter((d) => !d.deferred);
  const native = sent.filter((d) => d.origin === 'native' || d.origin === 'runtime');
  const inline = sent.filter((d) => d.origin === 'mcp' || d.origin === 'integration');
  const tools: FrozenTool[] = [
    ...native.map((d) => frozenTool(d, 'tools', d.group)),
    ...inline.map((d) => frozenTool(d, 'integrations', d.originRef ?? d.group)),
  ];
  const deferred: DeferredContext[] = [];
  const add = (id: DeferredContext['id'], list: readonly ContextToolDefinition[]) => {
    if (list.length === 0) return;
    const tokens = list.reduce((acc, d) => acc + o200kCount(toolText(d)), 0);
    deferred.push({ id, tokens, count: list.length });
  };
  const late = defs.filter((d) => d.deferred);
  add(
    'tools',
    late.filter((d) => d.origin === 'native' || d.origin === 'runtime'),
  );
  add(
    'integrations',
    late.filter((d) => d.origin === 'mcp' || d.origin === 'integration'),
  );
  return { tools, deferred };
}

function frozenTool(
  d: ContextToolDefinition,
  category: FrozenTool['category'],
  item: string,
): FrozenTool {
  return {
    name: d.name,
    description: d.description,
    inputSchema: { ...d.inputSchema },
    category,
    item,
  };
}

/** The text a definition costs: what the provider serialises (name, description, schema). */
export function toolText(d: Pick<ContextToolDefinition, 'name' | 'description' | 'inputSchema'>) {
  return JSON.stringify({ name: d.name, description: d.description, input_schema: d.inputSchema });
}

export interface SystemSectionsInput {
  run: ContextRun;
  agent: AgentPromptInfo;
  env: EnvironmentFacts;
  /** Whether any file tool is among the sent definitions (Files section, L07 §5.2). */
  fileTools: boolean;
  skills?: boolean;
  knowledge?: boolean;
}

/** Sections 3–9 (L07 §5.1), with the external-instruction reductions of §5.1. */
export function systemSections(input: SystemSectionsInput): FrozenSystem[] {
  const { run, agent, env } = input;
  const external = run.instructionSource === 'external';
  const out: FrozenSystem[] = [];
  out.push({
    section: 3,
    category: 'system',
    item: 'koda',
    text: renderKodaPrompt({
      agent: agent.name,
      role: agent.role,
      user: agent.userName,
      mode: run.permissionMode,
      agentLocale: agent.locale,
      memoryOrSkills: agent.memoryEnabled || !!input.skills,
      knowledge: !!input.knowledge,
      outputDir: input.fileTools ? runtimeRoot(agent.outputDir, run) : null,
      coding: run.conversationKind === 'session',
      channel: run.conversationKind === 'channel',
      unattended: run.unattended,
    }),
  });
  out.push({
    section: 4,
    category: 'system',
    item: 'koda',
    text: fill(T.ENVIRONMENT, {
      os: env.os,
      shell: env.shell,
      hostAlias: env.hostAlias,
      cwd: external ? runtimeRoot(agent.outputDir, run) : (env.workingDirectory ?? 'none'),
      branch: external ? 'none' : (env.branch ?? 'none'),
      mode: run.permissionMode,
    }),
  });
  if (agent.instructions.trim().length > 0) {
    out.push({
      section: 5,
      category: 'system',
      item: 'agent',
      text: fill(T.AGENT_INSTRUCTIONS, { instructions: agent.instructions }),
    });
  }
  // Section 6 is omitted for external-instruction runs (L07 §5.1, core3#4).
  const project = env.projectInstructions;
  if (!external && project !== null && project.text.trim() !== '') {
    const cut = truncateToTokens(project.text, PROJECT_INSTRUCTIONS_MAX_TOKENS);
    const body = cut.truncated ? `${cut.text}\n${T.PROJECT_TRUNCATED}` : cut.text;
    out.push({
      section: 6,
      category: 'system',
      item: 'project',
      text: fill(T.PROJECT_INSTRUCTIONS, { file: project.file, instructions: body }),
    });
  }
  return out;
}
