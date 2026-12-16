import { mkdir, realpath, writeFile } from 'node:fs/promises';
import { join, sep } from 'node:path';
import { expect, type ElectronApplication } from '@playwright/test';
import type { DesktopScenario } from './desktop';
import { rpc } from './launch';

export async function trackPage(app: ElectronApplication, desktop: DesktopScenario) {
  const team = await rpc<{ value: { id: string; storage: { outputDir: string } }[] }>(
    app,
    'onboarding.createTeam',
    {
      idempotencyKey: '01JM0CK00000000000000E2E01',
      starters: [{ id: 'lead', name: 'Frame', role: 'Helper' }],
    },
  );
  const lead = team.value[0];
  if (!lead) throw new Error('Missing starter');
  const dir = lead.storage.outputDir;
  expect(dir.startsWith(desktop.homeDir + sep)).toBe(true);
  await mkdir(dir, { recursive: true });
  expect((await realpath(dir)).startsWith(desktop.homeDir + sep)).toBe(true);
  const entry = 'frame example.html';
  await writeFile(join(dir, 'widget.css'), '#ready{color:rgb(17, 34, 51)}');
  await writeFile(
    join(dir, 'widget.js'),
    'document.getElementById("ready").textContent="Snapshot"',
  );
  const markup =
    '<!doctype html><link rel="dns-prefetch" href="//dns.frames.test"><link rel="preconnect" href="https://preconnect.frames.test"><link href="widget.css" rel="stylesheet"><p id="ready">Initial</p><script src="widget.js"></script>';
  await writeFile(join(dir, entry), markup);
  const { value } = await rpc<{ value: { id: string } }>(app, 'artifacts.track', {
    agentId: lead.id,
    path: entry,
  });
  return { id: value.id, dir, agentId: lead.id };
}
