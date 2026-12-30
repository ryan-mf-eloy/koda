import type { ComputerSessionView, TakeoverInput } from '@koda/contracts/entities/computer';
import type { Principal } from '@koda/contracts/principal';

/** The view of a take-over of this Core, as `computer.takeover.view` shows it (L23 §5.8). */
export interface TakenView {
  open(
    sessionId: string,
    clientId: string,
    signal: AbortSignal,
  ): AsyncGenerator<
    | { type: 'items'; items: { jpeg: string | null; widthPx: number; heightPx: number }[] }
    | { type: 'heartbeat'; at: string }
    | { type: 'end'; reason: 'completed' }
  >;
  input(sessionId: string, clientId: string, inputId: string, event: TakeoverInput): Promise<void>;
}

/** The sessions of this Core, as the desktop decides about them. */
export interface SessionControls {
  get(id: string): ComputerSessionView | undefined;
  end(id: string, reason: 'stopped_by_user'): Promise<void>;
  resume(id: string, by: Principal): Promise<unknown>;
  takeOverDone(id: string, by: Principal): Promise<unknown>;
}
