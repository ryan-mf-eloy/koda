import type { QueryResult } from '@/services';
import type { TerminalView } from '@/services/code';
export interface RestartTerminal {
  run: (input: { id: string }) => Promise<TerminalView | undefined>;
  state: string;
  error: QueryResult<unknown>['error'];
}
export function useRestartTerminal(): RestartTerminal | undefined {
  return undefined;
}
