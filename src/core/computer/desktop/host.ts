import type { InputBackend } from '@koda/contracts/computer-driver';
import type { BridgeParams, BridgeResult, CoreToMainMethod } from '@koda/contracts/host-bridge';
import { KodaError, type Clock } from '../../kernel';
import type { DesktopHost } from '../ports';
import { connectDriver, type DriverConnection, type DriverPort } from './port';

export interface MainBridge {
  call<M extends CoreToMainMethod>(method: M, params: BridgeParams<M>): Promise<BridgeResult<M>>;
}

/** What main sends without being asked. The entry of the Core feeds it. */
export interface DesktopInbox {
  driverPort(epoch: number, port: DriverPort): void;
  displaysChanged(): void;
}

/** How long the port of a started driver may take. It comes with the answer. */
const PORT_MS = 5_000;
/**
 * Main kills the driver first and tells the stop second (L23 §5.7), so the port closes before the
 * Core knows why. A session that ended meanwhile lost nothing.
 */
export const LOST_GRACE_MS = 1_000;

/** Main's half of desktop use over the bridge of L01 §3.6. */
export function createDesktopHost(deps: { clock: Clock }): {
  inbox: DesktopInbox;
  host(bridge: MainBridge): DesktopHost;
  close(): void;
} {
  const { clock } = deps;
  const lost = new Set<() => void>();
  const changed = new Set<() => void>();
  const arrivals = new Set<() => void>();
  let current: DriverConnection | undefined;
  let newest = 0;
  let closed = false;
  let grace: (() => void) | undefined;

  function settleGrace() {
    grace?.();
    grace = undefined;
  }

  const inbox: DesktopInbox = {
    driverPort(epoch, port) {
      if (closed || epoch <= newest) return port.close();
      newest = epoch;
      current?.close();
      current = connectDriver({
        epoch,
        port,
        clock,
        onLost() {
          if (current?.epoch === epoch) current = undefined;
          settleGrace();
          grace = clock.setTimer(LOST_GRACE_MS, () => {
            grace = undefined;
            for (const listener of [...lost]) listener();
          });
        },
      });
      for (const arrived of [...arrivals]) arrived();
    },
    displaysChanged() {
      for (const listener of [...changed]) listener();
    },
  };

  function connection(epoch: number): Promise<DriverConnection> {
    return new Promise((resolve, reject) => {
      const look = () => {
        const found = current?.epoch === epoch ? current : undefined;
        if (!found && newest < epoch) return;
        cancel();
        arrivals.delete(look);
        // A newer one came, or this one is gone again.
        if (found) resolve(found);
        else reject(new KodaError('computer.driver_failed'));
      };
      const cancel = clock.setTimer(PORT_MS, () => {
        arrivals.delete(look);
        reject(new KodaError('computer.driver_failed'));
      });
      arrivals.add(look);
      look();
    });
  }

  return {
    inbox,
    host: (bridge) => ({
      async call(method, params) {
        // The session is over, so main ends its driver. A driver whose port closes lets go.
        if (method === 'computer.indicator.hide') {
          settleGrace();
          current?.close();
          current = undefined;
        }
        return bridge.call(method, params);
      },
      async driver(backend: InputBackend) {
        const { driverEpoch } = await bridge.call('computer.startDriver', {});
        settleGrace();
        return (await connection(driverEpoch)).open(backend);
      },
      onDriverLost(listener) {
        lost.add(listener);
        return () => void lost.delete(listener);
      },
      onDisplaysChanged(listener) {
        changed.add(listener);
        return () => void changed.delete(listener);
      },
    }),
    close() {
      closed = true;
      settleGrace();
      current?.close();
      current = undefined;
    },
  };
}
