/** Only Core adapters construct a destination policy. Never accept it over RPC. */
export type ConnectionPolicy =
  | { kind: 'mcp-oauth'; allowedOrigins: readonly string[] }
  | { kind: 'mcp'; origin: string }
  | { kind: 'integration'; origins: readonly string[] }
  | { kind: 'registry' }
  | { kind: 'runtime'; origins: readonly string[]; maxBytes: number };

export interface ConnectionTransport {
  /** Guard a new physical request, without implicit redirect, cookie jar or automatic replay. */
  send(request: Request, policy: ConnectionPolicy): Promise<Response>;
}
