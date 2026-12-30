import type { Delegations, HomeCallRow, HomeCalls } from '../../hosts';
import { KodaError } from '../../kernel';
import {
  HomeAnswerSchema,
  HomeCallSchema,
  noHosts,
  type HomeTool,
  type HostSeam,
  type StoredCall,
} from '../../work/hosts';
import type { HostLinks } from './m10-hosts';
import type { Kernel } from './types';

/**
 * What the owner of hosts keeps for the calls of its runs (L18 §5.13.5, L24b §5.19). Automations on
 * a host come with package E1: until then no host fires one, and nothing is installed.
 */

/** What became an approval says so by its own id, which the owner of the tool gave it. */
const APPROVAL = `select id from approvals where run_id = ? and tool_name = ? and state = 'pending'
  and instr(coalesce(subject_ref, ''), ?) > 0 order by requested_at desc, rowid desc limit 1`;

const storedCall = (row: HomeCallRow): StoredCall => ({
  ...{ hostId: row.hostId, callId: row.callId, rootRunId: row.rootRunId, runId: row.runId },
  ...{ seq: row.seq, tool: row.tool as HomeTool, outcome: row.outcome },
  answer: HomeAnswerSchema.parse(row.answer),
  payload: row.outcome === 'needs_user' ? HomeCallSchema.parse(row.payload) : null,
});

export function homeSeam(
  k: Kernel,
  links: HostLinks,
  { calls, delegations }: { calls: HomeCalls; delegations(): Delegations },
): HostSeam {
  const { rows, cores } = links;
  const approval = k.db.conn.prepare(APPROVAL).pluck();

  /** Which approval a call waits for, so its end can end the call. */
  function waitsFor({ runId, tool, answer }: StoredCall): { approvalId: string } | null {
    if (answer.status !== 'pending_approval') return null;
    const { memory_id, skill_id } = answer.output as { memory_id?: string; skill_id?: string };
    const found: unknown = approval.get(runId, tool, memory_id ?? skill_id ?? '');
    return typeof found === 'string' ? { approvalId: found } : null;
  }

  return {
    host(hostId) {
      const row = rows.find(hostId);
      if (row?.mode !== 'remote-core') return undefined;
      return {
        ...{ id: row.id, name: row.name, autonomous: false, webhookBase: null },
        linked: cores.current(hostId) !== undefined,
        // The handshake carries no time. A time of a host is used, and never one after now (R4984).
        clockAhead: 0,
      };
    },
    hasRuntime: () => false,
    reachesModel: () => false,
    hasPath: () => Promise.resolve(false),
    installs: {
      of: () => undefined,
      wanted: () => [],
      knows: () => false,
      create: noHosts,
      want: () => undefined,
      takeOver: () => undefined,
    },
    runNow: () => Promise.reject(new KodaError('automation.host_not_autonomous')),
    calls: {
      find(hostId, callId) {
        const row = calls.find(hostId, callId);
        return row && storedCall(row);
      },
      save(tx, call) {
        const { answer, outcome } = call;
        const code = answer.status === 'needs_user' ? answer.code : undefined;
        calls.save(
          tx,
          { ...call, payload: outcome === 'pending_approval' ? waitsFor(call) : call.payload },
          code,
        );
      },
      applied: calls.applied,
    },
    /**
     * The worker is queued already, where its conversation lives (§5.32). Its caller waits on the
     * host in both cases, also for a worker that the host never gets.
     */
    place(tx, { wanted, ...placement }) {
      delegations().add(tx, placement);
      return wanted;
    },
    detach: (tx, hostId, callId) => delegations().detach(tx, hostId, callId),
  };
}
