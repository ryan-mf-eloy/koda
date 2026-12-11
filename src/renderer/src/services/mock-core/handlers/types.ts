import type { MockFeed } from '../feed';
import type { MockKernel } from '../kernel';
import type { MockState } from '../state';

/** What a mock handler can reach. */
export interface MockContext {
  kernel: MockKernel;
  state: MockState;
  feed: MockFeed;
  signal?: AbortSignal;
}

/** One procedure of the mock Core: a value, a promise, or an async iterator (streams). */
export type MockHandler = (input: Record<string, unknown>, ctx: MockContext) => unknown;

export type MockHandlers = Record<string, MockHandler>;
