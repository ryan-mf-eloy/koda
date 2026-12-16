import type { ToolClass } from '@koda/contracts/entities/tool';
import type { RunPolicyFacts, IntegrationDecision } from '../../guardrails';
import type { createIntegrationPolicy, PolicyTool } from '../../integrations';
import type { ApprovedMcpTool } from '../../mcp';
import type { DynamicToolContext, DynamicToolTarget } from '../../tools';
import type { nativeInventory } from './m5-native';

export interface ToolScope {
  agentId: string;
  projectId?: string;
  /** For an external instruction, null means no eligible delivering account. */
  deliveringAccountId?: string | null;
}
export interface DefinitionDeps {
  approved(selection: {
    name?: string;
    scope?: { agentId: string; projectId?: string };
  }): readonly ApprovedMcpTool[];
  native: ReturnType<typeof nativeInventory>;
  policy: Pick<ReturnType<typeof createIntegrationPolicy>, 'expose' | 'route' | 'classify'>;
  scope(ctx: DynamicToolContext): ToolScope | null;
  tainted(sessionId: string): boolean;
  untrusted(content: string, source: string): string;
  reply(input: {
    run: RunPolicyFacts;
    integrationId: string;
    accountId: string;
    name: string;
    args: Readonly<Record<string, unknown>>;
    recipientArgs: readonly string[];
    replyTool: boolean;
  }): Pick<IntegrationDecision, 'recipient' | 'replyInPlace' | 'urls'>;
}

export interface Operation {
  raw: string;
  integrationId: string | null;
  target: DynamicToolTarget;
  schema: Record<string, unknown>;
  description: string;
  name: string;
  hash: string;
  declared: readonly ToolClass[];
  defaults: readonly ToolClass[];
  tokenEstimate: number;
  timeoutMs: number;
  resourceUri?: string;
}

export function policyTool(op: Operation, scope: ToolScope): PolicyTool {
  return {
    id: op.integrationId!,
    agentId: scope.agentId,
    name: op.raw,
    schema: op.schema,
    classes: op.declared,
    ...(op.target.serverId ? { definitionHash: op.hash } : {}),
    ...(scope.deliveringAccountId ? { deliveringAccountId: scope.deliveringAccountId } : {}),
  };
}

export function* operations(
  d: DefinitionDeps,
  scope?: ToolScope,
  name?: string,
): Generator<Operation> {
  const selected = d.approved({ ...(scope ? { scope } : {}), ...(name ? { name } : {}) });
  for (const { server, row } of selected) {
    if (scope?.deliveringAccountId && server.integration_account_id !== scope.deliveringAccountId)
      continue;
    if (Boolean(server.integration_id) !== Boolean(server.integration_account_id)) continue;
    if (name && name !== row.name) continue;
    const { tool } = row;
    const resourceUri = tool._meta?.ui['resourceUri'];
    yield {
      raw: tool.name,
      integrationId: server.integration_id,
      target: {
        serverId: server.id,
        configHash: server.config_hash,
        accountId: server.integration_account_id,
      },
      schema: tool.inputSchema,
      description: [tool.title, tool.description].filter(Boolean).join('\n') || tool.name,
      name: row.name,
      hash: row.hash,
      declared: row.source.declared,
      defaults: row.source.defaults,
      timeoutMs: server.call_timeout_ms,
      tokenEstimate: row.tokenEstimate,
      ...(typeof resourceUri === 'string' ? { resourceUri } : {}),
    };
  }
  for (const { row, declared, integrationId, timeout } of d.native.list()) {
    if (name && name !== row.name) continue;
    yield {
      raw: row.tool.name,
      integrationId,
      target: { accountId: null, serverId: null, configHash: row.hash },
      schema: row.tool.inputSchema,
      description: row.tool.description,
      name: row.name,
      hash: row.hash,
      declared,
      defaults: ['network'],
      timeoutMs: timeout,
      tokenEstimate: row.tokenEstimate,
    };
  }
}
