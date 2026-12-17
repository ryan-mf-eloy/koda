/**
 * Headless Core entry (`koda-core`, L01 §5.13). Commands: `serve` runs the Core until SIGINT or
 * SIGTERM (`serve.ts`); `version` prints versions and the contract version; `vault init` and
 * `vault change-passphrase` set the vault's passphrase from a no-echo prompt (L03 §5.1); with no
 * command (M0) it opens the Core on its data dir, prints `system.info` as JSON and exits.
 */
import { homedir } from 'node:os';
import { CONTRACT_VERSION } from '@koda/contracts/version';
import { openCore, runVaultCli } from '../api';
import { CORE_VERSION, EXIT_CODES, asKodaError, exitCodeFor, loadHostArgs } from '../kernel';
import { passphrasePrompt } from './passphrase-prompt';
import { productionPorts, testCodeFixture } from './runtime';
import { startServe } from './serve';

function write(value: unknown): void {
  process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
}

async function main(argv: string[]): Promise<number | 'serving'> {
  const args = loadHostArgs(argv, {
    platform: process.platform,
    home: homedir(),
    env: process.env,
  });
  if (args.command === 'version') {
    write({
      coreVersion: args.config.appVersion ?? CORE_VERSION,
      contractVersion: CONTRACT_VERSION,
      buildId: args.config.buildId ?? 'dev',
      node: process.versions.node,
    });
    return EXIT_CODES.clean;
  }
  const fixture = __KODA_TEST_HOOKS__ ? testCodeFixture(args, process.env, homedir()) : {};
  const { config, ports } = productionPorts(argv, args.config);
  if (args.command === 'serve') {
    const serving = await startServe(config, args.serve, { ...ports, ...fixture });
    const stop = (): void => {
      void serving.stop().then((code) => process.exit(code));
    };
    process.on('SIGINT', stop);
    process.on('SIGTERM', stop);
    return 'serving';
  }
  const core = openCore(config, ports);
  if (args.command === 'vault') {
    try {
      await runVaultCli(
        core,
        args.positionals,
        passphrasePrompt({ input: process.stdin, output: process.stderr }),
      );
      return EXIT_CODES.clean;
    } finally {
      core.close();
    }
  }
  try {
    // The Core reading itself: no RPC principal involved (main's `system` client may only call
    // `feed.changes` and `settings.all`, L01 §5.9).
    write(core.info());
    return EXIT_CODES.clean;
  } finally {
    core.close();
  }
}

main(process.argv.slice(2)).then(
  (result) => {
    if (result !== 'serving') process.exit(result);
  },
  (error: unknown) => {
    const koda = asKodaError(error);
    process.stderr.write(
      `koda-core: ${koda.code} ${koda.detail ?? ''} ${JSON.stringify(koda.messageRef.params ?? {})}\n`,
    );
    process.exit(exitCodeFor(koda));
  },
);
