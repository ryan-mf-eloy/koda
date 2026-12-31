import { spawnSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { hasPowerShell } from '../../../../test/fake-windows';
import { readLines } from './facts';
import { WINDOWS_PROBE } from './windows-script';

/** Who is logged in at the screen of a Windows host, with a Windows that is told what to say. */

const ME = 'S-1-5-21-1-1-1-1000';
const OTHER = 'S-1-5-21-1-1-1-1001';
type Shell = readonly [session: number, owner: string | null];

function probe(shells: readonly Shell[]): string | undefined {
  const list = shells.map(
    ([session, owner]) =>
      `[pscustomobject]@{SessionId=${session.toString()};Owner='${owner ?? ''}'}`,
  );
  const asked = `function Get-CimInstance { param($ClassName,$Filter)
  if($ClassName -eq 'Win32_Process' -and $Filter -eq "Name='explorer.exe'"){ ${list.join(';')} } }
function Invoke-CimMethod { param($InputObject,$MethodName)
  if($MethodName -eq 'GetOwnerSid'){ [pscustomobject]@{Sid=$InputObject.Owner} } }
`;
  const script = (asked + WINDOWS_PROBE).replace(
    '[Security.Principal.WindowsIdentity]::GetCurrent().User.Value',
    `'${ME}'`,
  );
  const encoded = Buffer.from(script, 'utf16le').toString('base64');
  const { stdout } = spawnSync('pwsh', ['-NoProfile', '-EncodedCommand', encoded], {
    // The search for programs of this computer is no part of this test.
    env: { ...process.env, ComSpec: '/bin/false' },
    encoding: 'utf8',
  });
  const lines = readLines(stdout);
  expect(lines.one('done')).toBe('1');
  return lines.one('display');
}

describe.runIf(hasPowerShell)('the screen of a Windows host', { timeout: 60_000 }, () => {
  it('L23 §5.11: is there while this user has a desktop outside session 0', () => {
    expect(probe([[2, ME]])).toBe('win-interactive');
    expect(
      probe([
        [1, OTHER],
        [3, ME],
      ]),
    ).toBe('win-interactive');
  });

  it('L23 §5.11: is not there for the desktop of somebody else, for session 0 and for nobody', () => {
    expect(probe([[1, OTHER]])).toBeUndefined();
    // Without the rights to ask, Windows names no owner.
    expect(probe([[1, null]])).toBeUndefined();
    expect(probe([[0, ME]])).toBeUndefined();
    expect(probe([])).toBeUndefined();
  });
});
