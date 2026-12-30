import { fileURLToPath } from 'node:url';

/**
 * The Git of a computer reads settings of the whole computer, and so does Koda for the ends of lines
 * and the trust of TLS (L08 §5.12). A test must not depend on what an installer wrote there.
 */
process.env['GIT_CONFIG_SYSTEM'] ??= fileURLToPath(
  new URL('./git-machine.config', import.meta.url),
);
