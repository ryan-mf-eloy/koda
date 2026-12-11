import { notImplemented, type Implementer } from './shared';

/**
 * Package P2 (L03, M1 part): `vault.*`, `secrets.*`, `folders.*`, `audit.*`. The facade is what
 * `core/secrets` offers the API (L03 §3.1); `undefined` until the module lands.
 */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- P2 adds the members its handlers call.
export interface SecretsFacade {}

export function secretsRoutes(os: Implementer, secrets: SecretsFacade | undefined) {
  void secrets; // unused until the stubs below are replaced
  return {
    vault: {
      status: os.vault.status.handler(notImplemented('vault.status')),
      setup: os.vault.setup.handler(notImplemented('vault.setup')),
      unlock: os.vault.unlock.handler(notImplemented('vault.unlock')),
      setRecoveryPassphrase: os.vault.setRecoveryPassphrase.handler(
        notImplemented('vault.setRecoveryPassphrase'),
      ),
      rekey: os.vault.rekey.handler(notImplemented('vault.rekey')),
      reset: os.vault.reset.handler(notImplemented('vault.reset')),
    },
    secrets: {
      list: os.secrets.list.handler(notImplemented('secrets.list')),
      set: os.secrets.set.handler(notImplemented('secrets.set')),
      delete: os.secrets.delete.handler(notImplemented('secrets.delete')),
      reveal: os.secrets.reveal.handler(notImplemented('secrets.reveal')),
      copy: os.secrets.copy.handler(notImplemented('secrets.copy')),
      createForm: os.secrets.createForm.handler(notImplemented('secrets.createForm')),
      submitRequested: os.secrets.submitRequested.handler(
        notImplemented('secrets.submitRequested'),
      ),
      cancelRequested: os.secrets.cancelRequested.handler(
        notImplemented('secrets.cancelRequested'),
      ),
    },
    folders: {
      trust: os.folders.trust.handler(notImplemented('folders.trust')),
      untrust: os.folders.untrust.handler(notImplemented('folders.untrust')),
      list: os.folders.list.handler(notImplemented('folders.list')),
    },
    audit: {
      list: os.audit.list.handler(notImplemented('audit.list')),
    },
  };
}
