import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { RESTORE_REQUEST_FILE, RestoreRequestSchema } from '@koda/contracts/restore-request';
import { writeRestoreRequest } from './restore-request';

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('writeRestoreRequest (L01 §4.1, §6)', () => {
  it('leaves a request the Core accepts, with no temp file behind', () => {
    const dir = mkdtempSync(join(tmpdir(), 'koda-restore-'));
    dirs.push(dir);
    writeRestoreRequest(dir, new Date(Date.UTC(2026, 11, 11, 10)));
    const file = join(dir, RESTORE_REQUEST_FILE);
    const parsed = RestoreRequestSchema.safeParse(JSON.parse(readFileSync(file, 'utf8')));
    expect(parsed.success && parsed.data).toEqual({
      op: 'restore-latest',
      requestedAt: '2026-12-11T10:00:00.000Z',
    });
    expect(existsSync(`${file}.tmp`)).toBe(false);
  });
});
