import type { Approval, ApprovalAnswer } from '@koda/contracts/entities/approval';
import { KodaError, toKodaError } from '@koda/contracts/errors';
import { lockQuestion } from '../data/commands';
import type { LockQuestion } from '../data/connection';
import type { DataLayer } from '../data/data-layer';
import { runCommand } from '../data/hooks';
import type { Locale } from '@/domain';
import { canConfirm, confirm, register } from './biometric';
import { readOwnDevice } from './own-device';
import { refreshPush } from './push';
import type { PhoneRuntime } from './runtime';

/** The phone's app while it talks to the Core: its own row, the lock and the way out. */
export interface PhoneSession {
  /** Rejects when the person says no or the Core does not take the proof. */
  unlock(): Promise<void>;
  confirmApproval(approval: Approval, answer: ApprovalAnswer): Promise<void>;
  /** The menu of the user. The desktop opened the five minutes for it (L24 §5.9). */
  setUpBiometric(): Promise<void>;
  refresh(): Promise<void>;
  signOut(): Promise<void>;
  keepLocale(locale: Locale): void;
}

const OWN = 'own';

export function startPhoneSession(layer: DataLayer, runtime: PhoneRuntime): PhoneSession {
  const { store, keep } = runtime;
  const client = () => layer.transport.client;
  const ownId = () => layer.connection.current.principal?.slice('device:'.length);

  async function refresh(): Promise<void> {
    const id = ownId();
    if (!id) return;
    const own = await readOwnDevice(client(), id);
    store.set({ own });
    await keep.put(OWN, own);
  }
  /**
   * Reads the own row, which is a command: a locked phone gets a new question instead. One counts
   * for two minutes and once (L24 §5.9).
   */
  async function look(): Promise<LockQuestion | undefined> {
    try {
      await refresh();
      // The Core took a command, so it does not ask for the person any more.
      return void layer.connection.unlock();
    } catch (error) {
      const question = lockQuestion(toKodaError(error));
      if (!question) throw error;
      layer.connection.lock(question);
      return question;
    }
  }

  let seen = layer.connection.current.state;
  layer.connection.onChange(({ state }) => {
    if (state === seen) return;
    seen = state;
    if (state === 'unpaired') return layer.forget();
    if (state !== 'ready') return;
    // Neither is worth a message: the row comes with the next connection, the address too.
    look().catch(() => undefined);
    refreshPush(client()).catch(() => undefined);
  });

  return {
    refresh,
    async unlock() {
      const question = await look();
      if (!question) return;
      await client().remote.verify(await confirm(question));
      layer.connection.unlock();
    },
    async confirmApproval({ id, deviceChallenge }, answer) {
      if (!deviceChallenge) return;
      const userVerification = await confirm(deviceChallenge);
      await runCommand('approvals.answer', { approvalId: id, answer, userVerification });
    },
    async setUpBiometric() {
      const hash = runtime.handshakeHash();
      if (!hash || !(await canConfirm())) throw new KodaError('remote.webauthn_not_allowed');
      const credential = await register(hash, store.get().own?.name ?? 'Koda');
      await client().remote.devices.registerWebauthn(credential);
      await refresh();
    },
    /** The device leaves first. Without a connection it still forgets everything it has. */
    async signOut() {
      const id = ownId();
      if (id && layer.connection.isReady())
        await client()
          .remote.devices.revoke({ id: id as `dev_${string}` })
          .catch(() => undefined);
      await runtime.forget();
      // What the screens hold in memory goes with the page.
      location.reload();
    },
    keepLocale: (locale) => void keep.put('locale', locale).catch(() => undefined),
  };
}
