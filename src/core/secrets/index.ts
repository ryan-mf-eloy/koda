/**
 * `core/secrets` (L03, M1 part): the vault, the secret store and Secure Form, the redactor and its
 * logger hook, the child-environment allow-list, folder trust, path grants, the audit list and the
 * external-URL check. The row MAC (§5.14) is M3: its ports are declared and throw `core.internal`.
 */
export { createSecrets, PRIME_AT_UNLOCK, type Secrets, type SecretsDeps } from './create-secrets';
export { bridgeKeyWrapper } from './bridge-key-wrapper';
export { createRedactor } from './redactor';
export { redactingLogger } from './redacting-logger';
export {
  BASE_ENV,
  CONSUMER_ENV,
  PLATFORM_ENV,
  buildChildEnv,
  gitEnv,
  isListedEnvName,
  isNeverPassed,
  type ChildEnvOptions,
  type EnvConsumer,
} from './child-env';
export {
  parseVaultArgs,
  runVaultCommand,
  type VaultCliCommand,
  type VaultCliIo,
} from './vault-cli';
export type { Vault } from './vault';
export type * from './ports';
