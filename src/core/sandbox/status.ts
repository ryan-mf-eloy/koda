import type { SandboxStatus } from '@koda/contracts/entities/guardrails';
import type { ProbeRunner } from '../processes';
import type { SandboxReason } from './ports';

/**
 * Whether the local sandbox can start (L09 §5.10). Each platform is asked the way the library
 * will use it, so a sandbox that would fail later fails here first and `execute` is denied
 * (`sandbox_unavailable`) instead of running unconfined (R109):
 * - Linux: `bwrap` and `socat` exist, bubblewrap can make the user, pid and network
 *   namespaces (`userns_restricted` when the kernel or AppArmor refuses them), and the ripgrep
 *   the library scans deny paths with runs (`rg_missing`; the same command the library is given);
 * - macOS: `sandbox-exec` applies a trivial profile (`seatbelt_failed` when it cannot);
 * - Windows: no sandbox by default (`unsandboxed`, L09 §5.10 Windows row);
 * - anything else: `not_applicable`.
 */

export interface ProbeOutcome {
  status: SandboxStatus;
  reason: SandboxReason | null;
  /** The message key shown with the status (`guardrails.sandbox.*`). */
  reasonKey: string | null;
}

const PROBE_TIMEOUT_MS = 10_000;

const BWRAP_PROBE = [
  '--ro-bind',
  '/',
  '/',
  '--dev',
  '/dev',
  '--unshare-user',
  '--unshare-pid',
  '--unshare-net',
  '--proc',
  '/proc',
  '--',
  '/bin/true',
];

const SEATBELT_PROBE = ['-p', '(version 1)(allow default)', '/usr/bin/true'];

export async function probeSandbox(deps: {
  platform: NodeJS.Platform;
  probe: ProbeRunner;
  /** `/etc/os-release` text, `null` when absent (Ubuntu's AppArmor message, §5.10). */
  osRelease: () => string | null;
  /** The ripgrep command the library will be given; `null` is its default, `rg` on PATH. */
  ripgrep?: string | null;
}): Promise<ProbeOutcome> {
  const { platform, probe } = deps;
  if (platform === 'win32') return { status: 'unsandboxed', reason: null, reasonKey: null };
  if (platform === 'darwin') {
    const result = await probe.run('/usr/bin/sandbox-exec', SEATBELT_PROBE, PROBE_TIMEOUT_MS);
    return result.exitCode === 0 ? active() : unavailable('seatbelt_failed');
  }
  if (platform !== 'linux') return { status: 'not_applicable', reason: null, reasonKey: null };

  const bwrap = await probe.run('bwrap', BWRAP_PROBE, PROBE_TIMEOUT_MS);
  if (bwrap.notFound) return unavailable('bwrap_missing');
  if (bwrap.exitCode !== 0) {
    const outcome = unavailable('userns_restricted');
    return isRestrictingUbuntu(deps.osRelease())
      ? { ...outcome, reasonKey: 'guardrails.sandbox.ubuntu_userns' }
      : outcome;
  }
  const socat = await probe.run('socat', ['-V'], PROBE_TIMEOUT_MS);
  if (socat.notFound) return unavailable('socat_missing');
  const rg = await probe.run(deps.ripgrep ?? 'rg', ['--version'], PROBE_TIMEOUT_MS);
  if (rg.notFound || rg.exitCode !== 0) return unavailable('rg_missing');
  return active();
}

function active(): ProbeOutcome {
  return { status: 'active', reason: null, reasonKey: null };
}

function unavailable(reason: SandboxReason): ProbeOutcome {
  return { status: 'unavailable', reason, reasonKey: `guardrails.sandbox.reason.${reason}` };
}

/** Ubuntu 23.10 and later restrict unprivileged user namespaces through AppArmor (§5.10). */
export function isRestrictingUbuntu(osRelease: string | null): boolean {
  if (!osRelease) return false;
  const field = (name: string) =>
    new RegExp(`^${name}="?([^"\\n]*)"?$`, 'm').exec(osRelease)?.[1] ?? '';
  if (field('ID') !== 'ubuntu') return false;
  const [major, minor] = field('VERSION_ID').split('.').map(Number);
  if (major === undefined || !Number.isFinite(major)) return false;
  return major > 23 || (major === 23 && (minor ?? 0) >= 10);
}
