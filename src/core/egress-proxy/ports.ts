/**
 * Ports of the egress proxy module (L09 §5.11). Frozen at the M3 contract freeze as the name and
 * the methods below; P adds methods but does not rename or remove what other packages consume.
 */

// ---------------------------------------------------------------------------------------------
// Offered

export interface EgressListener {
  port: number;
  /** Credentials embedded in the command's proxy variables; never logged (rule 6). */
  proxyUrl: string;
  /** Whether any connection was made (L08 shell taint, L09 §5.11). */
  connected(): boolean;
  close(): Promise<void>;
}

export interface EgressProxy {
  /** One listener per process group, scoped to the run's allowed hosts. */
  open(input: { runId: string; agentId: string }): Promise<EgressListener>;
}
