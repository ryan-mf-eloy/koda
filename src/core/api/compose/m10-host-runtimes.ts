import type { HostTarget } from '@koda/contracts/host-builds';
import { MANAGED_RUNTIMES, type ManagedRuntime } from '@koda/contracts/views/hosts';
import { hostTargetOf, type HostRow, type RuntimePin } from '../../hosts';
import { managedRuntimePin, type RuntimeTarget } from '../../mcp';

/** The runtimes that this version pins, for the platform of a host (L24b §5.34, L29 §5.10). */

function targetOf(target: HostTarget, macOSVersion?: string): RuntimeTarget | undefined {
  const [, os, arch] = /^(darwin|linux-musl|linux)-(x64|arm64)$/.exec(target) ?? [];
  // The scripts of an MCP server on a host are those of a POSIX shell (L15 §5.15).
  return os && arch
    ? { os: os as RuntimeTarget['os'], arch: arch as RuntimeTarget['arch'], macOSVersion }
    : undefined;
}

/** Undefined where none runs, as on a macOS before 13. */
export function hostRuntimePin(
  kind: ManagedRuntime,
  target: HostTarget,
  osVersion?: string,
): RuntimePin | undefined {
  const there = targetOf(target, osVersion);
  if (!there) return undefined;
  try {
    const { version, bytes: size, sha256, url, mirrorUrl } = managedRuntimePin(kind, there);
    return { kind, version, size, sha256, url, mirrorUrl };
  } catch {
    return undefined;
  }
}

/** What the consent of a person names. */
export function offeredRuntimes({ capabilities }: Pick<HostRow, 'capabilities'>) {
  if (!capabilities) return [];
  const { os, arch, glibc, osVersion } = capabilities;
  const target = hostTargetOf(os, arch, glibc !== undefined);
  return MANAGED_RUNTIMES.flatMap((kind) => {
    const pin = target ? hostRuntimePin(kind, target, osVersion) : undefined;
    if (!pin) return [];
    const { version, url, size: bytes } = pin;
    return [{ kind, version, url, bytes, directory: `~/.koda/runtime/${kind}-${version}` }];
  });
}
