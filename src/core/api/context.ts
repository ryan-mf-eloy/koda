import type { Principal } from '@koda/contracts/principal';

/** Per-connection context. The principal comes from the channel, never from input (L01 §5.9). */
export interface RpcContext {
  principal: Principal;
  clientId: string;
}
