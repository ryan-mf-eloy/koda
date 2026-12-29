import { serveReads } from '../../db/reads.ts';
import { USAGE_READS } from '../../usage/reads.ts';

/**
 * The entry of the reader threads (L02 §5.3). It lists the reads of every module. In development
 * and in tests Node loads it without a bundler, so it imports only `reads.ts` files.
 */
serveReads([...USAGE_READS]);
