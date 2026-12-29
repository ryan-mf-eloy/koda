import { HostTargetSchema, type HostTarget } from '@koda/contracts/host-builds';

/** Which builds run on a host, by what `uname` says there. Null for a system without any. */

const ARCH: Readonly<Record<string, string>> = {
  x86_64: 'x64',
  amd64: 'x64',
  aarch64: 'arm64',
  arm64: 'arm64',
};

export function hostTargetOf(os: string, arch: string, glibc: boolean): HostTarget | null {
  const name = os === 'Darwin' ? 'darwin' : os === 'Linux' ? (glibc ? 'linux' : 'linux-musl') : os;
  const target = HostTargetSchema.safeParse(`${name}-${ARCH[arch] ?? arch}`);
  return target.success ? target.data : null;
}
