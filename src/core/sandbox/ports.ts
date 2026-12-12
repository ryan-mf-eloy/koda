import type { SandboxStatus } from '@koda/contracts/entities/guardrails';

/**
 * Ports of the sandbox module (L09 §5.10). Frozen at the M3 contract freeze as names and the
 * methods below; P adds methods but does not rename or remove what other packages consume.
 */

// ---------------------------------------------------------------------------------------------
// Offered

export interface SandboxProfile {
  readRoots: readonly string[];
  writeRoots: readonly string[];
  /** Loopback port of the egress proxy listener for this command. */
  proxyPort: number | null;
}

export interface Sandbox {
  status(): SandboxStatus;
  /** Wraps a command so it runs confined; `null` when the sandbox is unavailable (fail closed). */
  wrap(
    command: string,
    args: readonly string[],
    profile: SandboxProfile,
  ): { command: string; args: string[] } | null;
}
