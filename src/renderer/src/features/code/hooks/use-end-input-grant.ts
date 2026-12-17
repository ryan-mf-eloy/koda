import type { QueryResult } from '@/services';
export interface EndInputGrant {
  run: (input: { terminalId: string; deviceId?: string }) => Promise<{ ended: number } | undefined>;
  state: string;
  error: QueryResult<unknown>['error'];
}
/** L24 §3.4 will supply the desktop-only grant command. */
export function useEndInputGrant(): EndInputGrant | undefined {
  return undefined;
}
