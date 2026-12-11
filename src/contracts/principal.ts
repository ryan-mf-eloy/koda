/** Who is asking (L00 §4.2). Assigned by the Core from the channel, never from input. */
export type Principal =
  | 'local-desktop'
  | 'system'
  | `device:${string}`
  | `host:${string}`
  | `webhook:${string}`
  | `agent:${string}`;

export type PrincipalKind = 'local-desktop' | 'system' | 'device' | 'host' | 'webhook' | 'agent';

export function principalKind(principal: Principal): PrincipalKind {
  if (principal === 'local-desktop' || principal === 'system') return principal;
  return principal.slice(0, principal.indexOf(':')) as PrincipalKind;
}
