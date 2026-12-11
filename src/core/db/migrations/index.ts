import { kernelInit } from './20261211000000_kernel_init';
import type { Migration } from './types';

export type { Migration } from './types';

/** Every migration this binary knows, in any order (the runner sorts by id). */
export const MIGRATIONS: readonly Migration[] = [kernelInit];
