/** What the smoke run of a packaged app checks with the code of the Core itself (L29 §5.7). */
import { createProbeRunner } from '../processes';
import { createSrtBackend, probeSandbox } from '../sandbox';
import type { ProbeOutcome } from '../sandbox';
import { resolveBundledRipgrep } from './compose/ripgrep';

export { enableVectors } from '../db';

/** What the package brings. The other reasons are about the system, and a person can change those. */
const FAULTS: ReadonlySet<string> = new Set(['helper_failed', 'rg_missing', 'seatbelt_failed']);

/** Throws when the package is at fault. A system that allows no sandbox is an answer, not a fault. */
export function sandboxVerdict({ status, reason, detail }: ProbeOutcome): string {
  if (reason && FAULTS.has(reason)) throw new Error(detail ? `${reason}: ${detail}` : reason);
  return reason ? `${status}: ${reason}` : status;
}

export async function probeBundledSandbox(): Promise<string> {
  return sandboxVerdict(
    await probeSandbox({
      platform: process.platform,
      probe: createProbeRunner(process.env),
      osRelease: () => null,
      ripgrep: await resolveBundledRipgrep(),
      seccompHelper: (await createSrtBackend().seccompHelper?.()) ?? null,
    }),
  );
}
