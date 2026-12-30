import { mkdir, readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import type { TrustedCheckout } from '../../code';
import type { RunSnapshot } from '../../host-side/runs';
import { KodaError } from '../../kernel';
import type { ProviderNet } from '../../providers';
import type { Blobs } from '../../storage';
import { outputFolder, writeAgent, writeConversation } from './m10-host-agent';
import { writeLibrary } from './m10-host-library';
import { reachableModels, writeModels } from './m10-host-models';
import { writePolicy, writeSetting } from './m10-host-policy';
import { writeHomeTools } from './m10-host-tools-home';
import type { Kernel } from './types';

/** Where a run works: a checkout of a project that the person trusts (L24b §5.15, R4907). */
export interface HostCheckouts {
  register(checkout: TrustedCheckout): Promise<{ worktreeId: string; repoId: string }>;
}

/**
 * Turns a run bundle into the rows that the modules of a Core read (L24b §5.15). The engine, the
 * tools and the policy of a host are the ones of the desktop, so they find what they need where
 * they always look. The newest bundle of an agent says how it works from now on.
 */
export function hostSnapshot(
  k: Kernel,
  deps: {
    net: Pick<ProviderNet, 'probe' | 'checkBaseUrl'>;
    blobs: Pick<Blobs, 'addRef' | 'pathOf'>;
    checkouts: HostCheckouts;
    /** After the commit: what the modules keep in memory is old. */
    written(): void;
  },
): RunSnapshot {
  const home = k.ports.osUser.homeDir ?? homedir();
  const at = { clock: k.clock, home, blobs: deps.blobs };
  return {
    reach: reachableModels(deps.net),
    async prepare(bundle, chain) {
      const [primary] = chain;
      if (!primary) throw new KodaError('host.provider_unreachable');
      await mkdir(outputFolder(home, bundle.agent), { recursive: true });
      const texts = new Map<string, string>();
      for (const { instructions: id } of bundle.skills)
        texts.set(id, await readFile(deps.blobs.pathOf(id), 'utf8'));
      const checkout = bundle.checkout && (await deps.checkouts.register(bundle.checkout));
      return (tx) => {
        writeModels(k, tx, bundle, chain);
        writeAgent(at, tx, bundle, primary);
        writeConversation(at, tx, bundle, primary, checkout?.worktreeId ?? null);
        writeHomeTools(tx, bundle, k.clock.now());
        writePolicy(at, tx, bundle, checkout?.repoId ?? null);
        if (bundle.checkout)
          writeSetting(tx, k.clock.now(), 'git.coAuthor', bundle.checkout.coAuthor);
        writeLibrary(at, tx, bundle, (id) => texts.get(id) ?? '');
        tx.afterCommit(deps.written);
      };
    },
  };
}
