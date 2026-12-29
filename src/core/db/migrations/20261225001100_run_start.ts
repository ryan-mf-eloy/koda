import type { Migration } from './types';

/**
 * What `startWorkRun` writes with a run (L06 §2.3, §5.3 rule 9). The cap is a snapshot: the task,
 * routine or caller it came from may change later, and the run keeps the limit it started under. A
 * start key makes a repeated start return the run it already made.
 */
export const runStart: Migration = {
  id: '20261225001100_run_start',
  sql: `
ALTER TABLE runs ADD COLUMN mode_cap TEXT CHECK (mode_cap IS NULL OR mode_cap IN (
  'plan', 'ask', 'auto-edit', 'full-access'));
ALTER TABLE runs ADD COLUMN mode_cap_from TEXT CHECK (
  (mode_cap_from IS NULL) = (mode_cap IS NULL) AND
  (mode_cap_from IS NULL OR mode_cap_from IN ('delegation', 'origin')));
ALTER TABLE runs ADD COLUMN lender_run_id TEXT;
ALTER TABLE runs ADD COLUMN start_key TEXT;
CREATE INDEX runs_lender ON runs (lender_run_id) WHERE lender_run_id IS NOT NULL;
CREATE UNIQUE INDEX runs_start_key ON runs (start_key) WHERE start_key IS NOT NULL;
`,
};
