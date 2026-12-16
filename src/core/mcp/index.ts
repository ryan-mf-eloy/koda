import type { ServerRow, Observed } from './tools/records';
export type * from './ports';
export { definitionRisk } from './tools/definition';
export { managedRuntimePin, type ManagedRuntimePin, type RuntimeTarget } from './runtime-pins';
export * from './oauth';
export * from './launch';
export { createMcpDialer, type DialerDeps } from './protocol/dialer';
export * from './frames';

export interface ApprovedMcpTool {
  server: ServerRow;
  row: Observed;
}
