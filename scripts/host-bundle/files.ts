/**
 * Which files of a package go to a host. A host gets what runs and the licences: no source, map,
 * type, test or binary of another system. `allowed` is the same rule for a finished archive.
 */
import { readdirSync } from 'node:fs';
import { join } from 'node:path';

export type Target = 'linux-x64' | 'win32-x64';

const LICENCE = /^(?:licen[cs]e|copying|notice|thirdparty[-_a-z]*|copyright|ofl)(?:[-._][^/]*)?$/i;
const RUNS = /(?:\.(?:js|cjs|mjs|json|node|wasm|dll|pfb|ttf|bcmap|icc|gz)|\.so(?:\.\d+)*|\.data)$/i;
/** `rg`, `apply-seccomp` and other programs that a package ships for one system. */
const PROGRAM = /(?:^|\/)(?:bin|vendor|prebuilds|build\/Release)\/(?:[^/]+\/)*[^/.]+(?:\.exe)?$/;
const TESTS =
  /(?:^|\/)(?:tests?|__tests__|__mocks__|spec|benchmarks?|examples?|coverage|\.github)\//i;
const SOURCES =
  /\.d\.[cm]?ts(?:\.map)?$|\.map$|(?:^|\/)(?:tsconfig[^/]*|\.package-lock|package-lock)\.json$/i;

/** Names of systems and processors in the paths of prebuilt binaries. */
const FOREIGN: Record<Target, RegExp> = {
  'linux-x64':
    /(?:^|[/._-])(?:darwin|macos|win32|windows|win|freebsd|android|musl|linuxmusl|arm64|aarch64|arm|armv7l?|ia32|x86|s390x|ppc64(?:le)?|riscv64|loong64)(?=[/._-]|$)/i,
  'win32-x64':
    /(?:^|[/._-])(?:darwin|macos|linux|freebsd|android|musl|linuxmusl|arm64|aarch64|arm|armv7l?|ia32|x86|s390x|ppc64(?:le)?|riscv64|loong64)(?=[/._-]|$)/i,
};
const NATIVE = /(?:\.(?:node|dll|exe|dylib)|\.so(?:\.\d+)*)$/i;

/** A program without an ending in its name, which must keep the right to run. */
export const isProgram = (path: string) => PROGRAM.test(path) && !RUNS.test(path);

/** `path` is relative to the package, for example `dist/index.js`. */
export function wanted(path: string, name: string, target: Target): boolean {
  const base = path.slice(path.lastIndexOf('/') + 1);
  if (LICENCE.test(base)) return !TESTS.test(path);
  if (TESTS.test(path) || SOURCES.test(path)) return false;
  const native = NATIVE.test(path) || isProgram(path);
  if (!native) return RUNS.test(path);
  return !FOREIGN[target].test(name + '/' + path);
}

/** A package for another system, for example `sqlite-vec-darwin-arm64`. */
export const foreign = (name: string, target: Target) =>
  /(?:^@img\/sharp|^sqlite-vec|canvas|ripgrep)-/.test(name) && FOREIGN[target].test(name);

export function filesOf(folder: string, name: string, target: Target): string[] {
  return readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) =>
      join(entry.parentPath, entry.name)
        .slice(folder.length + 1)
        .replaceAll('\\', '/'),
    )
    .filter((path) => !/(?:^|\/)node_modules\//.test(path) && wanted(path, name, target))
    .sort();
}
