import {
  coveredSettingsFilter,
  createIntegrityFacade,
  interimStateSource,
  liveCoveredEntries,
  type IntegrityFacade,
  type Secrets,
} from '../../secrets';
import type { Kernel } from './types';

/**
 * Step 2 of the M3 breakdown §2.5 (package M, L03 §5.14): every owner's `COVERED_ROWS` entry is
 * registered before anything reads a covered row (L03's `trusted_folders` is registered by
 * `createSecrets`), then the one-time seal (R104) runs and the load-time verification is armed
 * for every unlock. Returns the `guardrails.reviewIntegrity` facade.
 */
export function buildRowMac(k: Kernel, secrets: Secrets): IntegrityFacade {
  // `agents` and `guardrails.*` settings join once their owners sign (AWAITING_OWNER_SIGNING).
  for (const entry of liveCoveredEntries(k.ports.runtime.platform)) {
    secrets.coveredRows.register(entry);
  }
  void secrets.rowMac.start();
  const { integrity, reader } = secrets.rowMac;
  // Every `guardrails.*` read through the kernel's settings is verified (adv-m3 tools #2).
  k.settings.coverReads?.(
    coveredSettingsFilter(reader, () => {
      const state = secrets.vault.state();
      return state === 'locked' || state === 'unlocked';
    }),
  );
  return createIntegrityFacade({
    integrity,
    feed: k.feed,
    source: interimStateSource({ db: k.db, reader, integrity, settings: k.settings }),
  });
}
