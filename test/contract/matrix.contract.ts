import { describe, expect, it } from 'vitest';
import { answered, coverageRows, type RunCase } from './matrix';

describe('contract coverage accounting (L28 §5.4)', () => {
  it('counts passed helper calls and separates setup, skipped and failed tests from evidence', () => {
    const call = { leg: 'mock', path: 'p', result: 'output' } as const;
    const cases: RunCase[] = [
      { state: 'passed', file: 'calls', calls: [call, call] },
      ...(['setup', 'skipped', 'failed'] as const).map((state) => ({
        state,
        file: 'other',
        calls: [{ ...call, leg: 'real' as const }],
      })),
    ];
    const [row] = coverageRows(['p'], cases);
    expect(row?.mock).toMatchObject({ called: 2, validated: 2, files: ['calls'] });
    expect(row?.real).toMatchObject({ called: 0, validated: 0, files: [], setup: 1, ignored: 2 });
  });

  it('distinguishes open streams, checked frames, valid rejections and missing handlers', () => {
    const rows = coverageRows(
      ['stream', 'command', 'negative', 'absent'],
      [
        {
          state: 'passed',
          file: 'suite',
          calls: [
            { leg: 'real', path: 'stream', result: 'open' },
            { leg: 'mock', path: 'stream', result: 'frame' },
            { leg: 'mock', path: 'command', result: 'output' },
            { leg: 'real', path: 'negative', result: 'error', code: 'rpc.forbidden' },
            { leg: 'mock', path: 'absent', result: 'missing' },
          ],
        },
      ],
    );
    const row = (name: string) => rows.find(({ path }) => path === name);
    expect(row('stream')?.real).toMatchObject({ called: 1, validated: 0, open: 1 });
    expect(row('stream')?.mock).toMatchObject({ called: 1, validated: 1, frames: 1 });
    expect(row('command')?.mock.validated).toBe(1);
    expect(row('negative')?.real).toMatchObject({
      called: 1,
      validated: 0,
      errors: ['rpc.forbidden'],
    });
    expect(row('absent')?.mock.called).toBe(0);
    expect(rows.filter(({ real }) => answered(real)).map(({ path }) => path)).toEqual(['negative']);
  });
});
