import type { StatusSnapshot } from '@/domain';
import type { AgentStatus } from '@/design-system/primitives';

/** CI state as a status glyph. */
export const ciStatus: Record<NonNullable<StatusSnapshot['ci']>, AgentStatus> = {
  passing: 'done',
  failing: 'failed',
  pending: 'working',
};
