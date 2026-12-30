import { useState } from 'react';
import { useCommand, type HostJobProgress, type HostView } from '@/services';

/** Installs and updates the Koda of a host, and knows the job that this window follows (L24b §5.13). */
export function useHostCore(host: HostView) {
  const id = host.id as `hst_${string}`;
  const installing = useCommand('hosts.installCore');
  const updating = useCommand('hosts.updateCore');
  const [jobId, setJobId] = useState<string>();
  const [said, setSaid] = useState<HostJobProgress>();
  const follow = async (asked: Promise<{ jobId: string } | undefined>) => {
    const job = await asked;
    if (!job || job.jobId === jobId) return;
    setSaid(undefined);
    setJobId(job.jobId);
  };
  return {
    jobId,
    said,
    hear: setSaid,
    working: jobId !== undefined && said?.done !== true,
    pending: installing.state === 'pending' || updating.state === 'pending',
    refused: installing.error ?? updating.error,
    install: () => follow(installing.run({ id })),
    update: () => follow(updating.run({ id, whenIdle: true })),
    stopAndUpdate: () => follow(updating.run({ id, whenIdle: false, stopRuns: true })),
  };
}
