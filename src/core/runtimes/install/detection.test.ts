import { unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { migratedTestDb } from '../../db/testing';
import { isKodaError } from '../../kernel';
import { installFixture } from './install-fixture';

const current = installFixture(migratedTestDb);

async function connected() {
  const f = current();
  f.peer();
  await f.detect();
  await f.flag();
  const id = await f.login();
  const read = () => {
    try {
      return f.installs.facts(id, null).revision;
    } catch (error) {
      return isKodaError(error) ? error.code : 'unknown';
    }
  };
  return { ...f, id, read };
}

it.skipIf(process.platform === 'win32')(
  'L05 §5.3 R4060: a routine detection never withdraws an unchanged installation',
  async () => {
    const { t, detect, read } = await connected();
    const before = read();
    const seen: string[] = [];
    const off = t.bus.on('feed.appended', () => seen.push(read()));
    const pass = detect();
    seen.push(read());
    await pass;
    off();
    expect(seen.length).toBeGreaterThan(1);
    expect(new Set(seen)).toEqual(new Set([before]));
  },
);

it.skipIf(process.platform === 'win32')(
  'L05 §5.3 R4060: a replaced, unsupported or missing executable still loses its authority',
  async () => {
    const { peer, detect, read, dir } = await connected();
    const before = read();
    peer('2.1.352');
    const pass = detect();
    expect(read()).toBe('runtime.not_executable');
    await pass;
    expect(read()).toMatch(/^[0-9a-f]{64}$/);
    expect(read()).not.toBe(before);

    // The same file can start reporting another version, such as a launcher that updated its target.
    const path = join(dir.path, 'claude');
    writeFileSync(path, `#!/bin/sh\nread -r v < "${join(dir.path, 'version')}"\necho "$v"\n`, {
      mode: 0o700,
    });
    writeFileSync(join(dir.path, 'version'), '2.1.351\n');
    await detect();
    expect(read()).toMatch(/^[0-9a-f]{64}$/);
    writeFileSync(join(dir.path, 'version'), '1.0.0\n');
    await detect();
    expect(read()).toBe('runtime.version_unsupported');

    unlinkSync(path);
    await detect();
    expect(read()).toBe('runtime.not_installed');
  },
);
