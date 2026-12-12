import type { Duplex } from 'node:stream';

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
  /** P: hosts refused for this process group, in first-seen order (`blocked_hosts`, §5.11). */
  blockedHosts(): readonly string[];
}

export interface EgressProxy {
  /** One listener per process group, scoped to the run's allowed hosts. */
  open(input: {
    runId: string;
    agentId: string;
    stepId?: string;
    /**
     * P2: called once, synchronously, when the group's first connection is established (L08
     * §5.5 shell taint, AC 24): a background job taints its session while it runs, not at exit.
     */
    onConnected?: () => void;
  }): Promise<EgressListener>;
  /** P: the loopback port every listener shares (started on first use). */
  port(): Promise<number>;
  /** P: stops the server and refuses every listener. */
  close(): Promise<void>;
}

// ---------------------------------------------------------------------------------------------
// Consumed

/** Why a connection is refused (the `egress.blocked` reasons of L09 §3.4). */
export type EgressBlockReason = 'not_allowed' | 'write_on_fetch_only' | 'killed';

/**
 * G (L09 §5.11): the run's host lists — the default list, repo remotes, `egress_hosts` entries,
 * MAC-valid `host` rules, `fetch-only` only for tainted or unattended runs, run grants from an
 * answered `egress` approval, the kill switch. Synchronous: it reads G's in-memory state.
 */
export interface EgressPolicy {
  decide(input: {
    runId: string;
    agentId: string;
    host: string;
    port: number;
  }):
    | { allow: true }
    | { allow: false; reason: EgressBlockReason; hostClass: 'fetch-only' | 'write-capable' };
}

/** A (L09 §5.8): raises the `egress` approval "Allow network access to <host>". */
export interface EgressApprovals {
  raise(input: {
    runId: string;
    agentId: string;
    stepId: string | null;
    host: string;
    hostClass: 'fetch-only' | 'write-capable';
  }): void;
}

/** The stored `egress.blocked` event (L09 §3.4; host only, never a path or query). */
export interface EgressEvents {
  blocked(payload: {
    host: string;
    runId: string;
    agentId: string;
    reason: EgressBlockReason;
  }): void;
}

/** Opens the upstream TCP connection of an allowed request (the real one is `net.connect`). */
export interface EgressDialer {
  connect(host: string, port: number): Promise<Duplex>;
}

/** 128 random bits per listener token (never a counter or a clock value). */
export type TokenSource = () => string;
