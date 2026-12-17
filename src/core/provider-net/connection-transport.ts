/** Only Core adapters construct a destination policy. Never accept it over RPC. */
export type ConnectionPolicy =
  | { kind: 'mcp-oauth'; serverOrigin?: string | undefined; allowedOrigins: readonly string[] }
  | { kind: 'mcp'; origin: string }
  | {
      kind: 'integration';
      configuredOrigin?: string | undefined;
      origins: readonly string[];
      manualForgeRedirect?: true;
    }
  | { kind: 'registry' }
  | { kind: 'runtime'; origins: readonly string[]; maxBytes: number };

export interface ConnectionTransport {
  /** Guard a new physical request, without implicit redirect, cookie jar or automatic replay. */
  send(request: Request, policy: ConnectionPolicy): Promise<Response>;
}

export type OAuthPolicy = Extract<ConnectionPolicy, { kind: 'mcp-oauth' }>;
export interface OAuthTransport extends ConnectionTransport {
  checkOAuth(url: string, policy: OAuthPolicy, signal?: AbortSignal): Promise<void>;
}

export interface OAuthCallback {
  uri: string;
  ephemeral: boolean;
  callback: Promise<URLSearchParams | null>;
  close(): void;
}
export type OAuthListener = (input: {
  state: string;
  ephemeral: boolean;
  signal: AbortSignal;
}) => Promise<OAuthCallback>;
