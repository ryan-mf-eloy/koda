import type { McpConfig } from './entities/mcp';

export function mcpEditBase(config: McpConfig, transport?: McpConfig['transport']): McpConfig {
  if (!transport || transport === config.transport) return config;
  // A different transport has its own endpoint, credentials and trust decisions.
  const { name, scope, callTimeoutMs, idleStopMs, concurrency } = config;
  return {
    name,
    scope,
    transport,
    callTimeoutMs,
    idleStopMs,
    concurrency,
    args: [],
    headers: [],
    env: [],
    secretArgs: [],
    secretUrl: false,
  };
}

export function missingMcpValues(config: McpConfig) {
  return Boolean(
    config.missingArgs?.length ||
    config.missingUrl ||
    config.env.some((e) => !e.set) ||
    config.headers.some((h) => !h.set),
  );
}
