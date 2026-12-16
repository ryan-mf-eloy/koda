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
