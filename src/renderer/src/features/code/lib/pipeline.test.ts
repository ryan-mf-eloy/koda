import { describe, expect, it } from 'vitest';
import type { Check, Pipeline, PipelineJob } from '@/domain';
import { classifyLogLine, firstErrorLine } from './log';
import { applyJobStatuses, defaultJob, jobKey, rollUp } from './pipeline';

const job = (id: string, status: Check['status'], log?: string): PipelineJob => ({
  id,
  name: id,
  status,
  log,
});

const pipeline = (jobs: PipelineJob[][]): Pipeline =>
  ({
    id: 'p',
    status: rollUp(jobs.flat()),
    stages: jobs.map((stageJobs, index) => ({ name: `s${index}`, jobs: stageJobs })),
  }) as Pipeline;

describe('rollUp', () => {
  it('prefers running, then failure, then cancelled', () => {
    expect(rollUp([job('a', 'failure'), job('b', 'running')])).toBe('running');
    expect(rollUp([job('a', 'failure'), job('b', 'cancelled')])).toBe('failure');
    expect(rollUp([job('a', 'success'), job('b', 'cancelled')])).toBe('cancelled');
  });

  it('distinguishes fully queued from partly queued', () => {
    expect(rollUp([job('a', 'queued'), job('b', 'queued')])).toBe('queued');
    expect(rollUp([job('a', 'success'), job('b', 'queued')])).toBe('running');
    expect(rollUp([job('a', 'success'), job('b', 'skipped')])).toBe('success');
    expect(rollUp([job('a', 'skipped')])).toBe('skipped');
  });
});

describe('applyJobStatuses', () => {
  const failing = pipeline([[job('lint', 'success')], [job('e2e', 'failure')]]);

  it('returns the same pipeline when nothing changes', () => {
    expect(applyJobStatuses(failing, {})).toBe(failing);
    expect(applyJobStatuses(failing, { [jobKey(job('e2e', 'failure'))]: 'failure' })).toBe(failing);
  });

  it('applies a re-run and recomputes the pipeline status', () => {
    const rerun = applyJobStatuses(failing, { 'job:e2e': 'running' });
    expect(rerun.status).toBe('running');
    expect(rerun.stages[1]!.jobs[0]!.status).toBe('running');
    const passed = applyJobStatuses(failing, { 'job:e2e': 'success' });
    expect(passed.status).toBe('success');
  });
});

describe('defaultJob', () => {
  it('selects the failing job first, then running, then the last with a log', () => {
    expect(defaultJob(pipeline([[job('a', 'success', 'ok')], [job('b', 'failure')]]))?.id).toBe(
      'b',
    );
    expect(defaultJob(pipeline([[job('a', 'success')], [job('b', 'running')]]))?.id).toBe('b');
    expect(
      defaultJob(
        pipeline([[job('a', 'success', 'x')], [job('b', 'success', 'y'), job('c', 'skipped')]]),
      )?.id,
    ).toBe('b');
  });
});

describe('log classification', () => {
  it('colors commands, errors, passes and warnings', () => {
    expect(classifyLogLine('$ pnpm test')).toBe('command');
    expect(classifyLogLine('✘ checkout › address form (4.1s)')).toBe('error');
    expect(classifyLogLine('Error: expected "Ship" to be visible')).toBe('error');
    expect(classifyLogLine('✓ 128 passed (12s)')).toBe('success');
    expect(classifyLogLine('warning: peer dependency')).toBe('warning');
    expect(classifyLogLine('    at Object.<anonymous>')).toBe('muted');
    expect(classifyLogLine('')).toBe('plain');
  });

  it('finds the first error line', () => {
    expect(firstErrorLine(['$ run', 'ok', 'FAIL e2e', 'Error: boom'])).toBe(2);
    expect(firstErrorLine(['fine'])).toBe(-1);
  });
});
