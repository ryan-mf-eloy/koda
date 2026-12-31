import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { hostServer, npmCli, NPM_INTEGRITY, WHEEL_HASH } from './m10-host-mcp';

export { NPM_INTEGRITY };

/**
 * The programs of a Windows host as shell scripts of this computer, for `test/fake-windows`. They get
 * each path in the words of Windows. None of them asks anybody for a package.
 */

/** Turns each `Z:\\…` among the arguments into the name that this computer has for it. */
const OWN = `export PATH=/usr/bin:/bin
for a; do
  shift
  case $a in [Zz]:*) a=$(printf '%s' "\${a#??}" | tr '\\\\' /) ;; esac
  set -- "$@" "$a"
done
`;

export interface WindowsInstallers {
  /** A program in the search path of the host. Without its ending it is an `.exe`. */
  put(name: string, script: string): string;
  node(folder: string): void;
}

/** `node` with npm, `uv` and `docker` in `bin`. The server writes its log in `home`. */
export function windowsInstallers(home: string, bin = join(home, '..', 'bin')): WindowsInstallers {
  const server = hostServer(home, join(home, 'mcp-log'));
  const log = join(home, 'install-log');
  const put: WindowsInstallers['put'] = (name, script) => {
    const file = join(bin, name);
    // The host asks `/proc` when a program began, so each one lives for a moment.
    writeFileSync(file, `#!/bin/sh\n${OWN}${script}\n`, { mode: 0o755 });
    return file;
  };
  const node: WindowsInstallers['node'] = (folder) => {
    const npm = join(folder, 'node_modules/npm/bin');
    if (!existsSync(npm)) mkdirSync(npm, { recursive: true });
    writeFileSync(join(npm, 'npm-cli.js'), npmCli(home));
    writeFileSync(
      join(folder, 'node.exe'),
      `#!/bin/sh\n${OWN}case $1 in --version|*npm-cli.js) sleep 0.5 ;; esac\nexec '${process.execPath}' "$@"\n`,
      { mode: 0o755 },
    );
  };
  node(bin);
  put(
    'uv.exe',
    `sleep 0.5
[ "$1" = --version ] && { echo 'uv 0.9.1 (abc 2026-01-01)'; exit 0; }
printf '%s\\n' "uv $* HOME=$HOME PROFILE=$USERPROFILE" >> '${log}'
case "$1 $2" in
  'pip compile') printf 'example==1.2.0 --hash=${WHEEL_HASH}\\n' > requirements.txt ;;
  'venv .venv') mkdir -p .venv/Scripts ;;
  'pip install')
    printf '#!/bin/sh\\nexec ${process.execPath} ${server} "$@"\\n' > .venv/Scripts/example.exe
    chmod 700 .venv/Scripts/example.exe ;;
esac`,
  );
  put(
    'docker.exe',
    `case "$1" in
  version) sleep 0.5; cat '${home}/docker-is' 2>/dev/null || echo linux; exit ;;
esac
printf '%s\\n' "docker $*" >> '${log}'
case "$1" in
  pull) sleep 0.5; echo layers ;;
  image) sleep 0.5; echo 'example@sha256:${'a'.repeat(64)}' ;;
  run) exec '${process.execPath}' '${server}' "$@" ;;
esac`,
  );
  return { put, node };
}
