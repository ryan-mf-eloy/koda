import { getDataLayer } from './data/runtime';

/** A command acknowledges scheduling only. A job is successful when the Core reports completion. */
export async function storageJobSucceeded(jobId: string): Promise<boolean> {
  const { client } = getDataLayer().transport;
  const changes = await client.jobs.watch({ jobId });
  for await (const frame of changes) {
    if (frame.type !== 'snapshot') continue;
    const status = frame.value.status;
    if (status === 'done') return true;
    if (status !== 'queued' && status !== 'leased') return false;
  }
  return false;
}

/**
 * How a job ended that restarts the Core when it succeeds. The restart cuts the watch, so only a
 * refusal of the job itself is a failure.
 */
export async function restartJobFailed(jobId: string): Promise<boolean> {
  const { client } = getDataLayer().transport;
  try {
    for await (const frame of await client.jobs.watch({ jobId })) {
      if (frame.type !== 'snapshot') continue;
      const { status } = frame.value;
      if (status !== 'queued' && status !== 'leased') return status !== 'done';
    }
  } catch {
    // The Core is gone, as announced.
  }
  return false;
}
