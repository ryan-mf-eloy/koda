import { it } from 'vitest';
import { runs } from '../../../../test/fake-windows/runner';
import { COMMON, END_TREE } from './shell';
import { realWindows } from './testing-real';

const say = (words: string) => console.warn(`[probe] ${words}`);
const never = new AbortController().signal;

/** What an SSH session of a user without the rights of an administrator may do. */
it.runIf(process.env['KODA_PROBE'] === '1')('probe', { timeout: 600_000 }, async () => {
  const host = await realWindows(true);
  const node = process.execPath.replaceAll("'", "''");
  const ask = async (name: string, text: string) => {
    const said = await host.driver
      .script(
        `${COMMON}${END_TREE}$ErrorActionPreference='Continue'
$w=[Diagnostics.Stopwatch]::StartNew()
function Tree { $s=New-Object Diagnostics.ProcessStartInfo; $s.FileName='${node}'; $s.UseShellExecute=$false; $s.CreateNoWindow=$true; $s.RedirectStandardInput=$true
  $s.Arguments='-e "require(''child_process'').spawn(''ping'',[''-n'',''50'',''127.0.0.1'']);setTimeout(()=>{},50000)"'
  $p=[Diagnostics.Process]::Start($s); Start-Sleep -Milliseconds 1500; $w.Restart(); $p }
function Pings { @(Get-Process -Name ping -ErrorAction SilentlyContinue).Count }
${text}
"took $($w.ElapsedMilliseconds)"`,
        { timeoutMs: 90_000, signal: never },
      )
      .catch((error: unknown) => ({ code: -1, stdout: '', stderr: String(error) }));
    say(`${name}: ${JSON.stringify(said).slice(0, 1_500)}`);
  };
  await ask('who', 'whoami /all | Select-Object -First 60');
  await ask(
    'taskkill tree',
    '$p=Tree; taskkill.exe /T /F /PID $p.Id 2>&1; "$LASTEXITCODE left $(Started $p.Id) $(Pings)"',
  );
  await ask(
    'taskkill one',
    '$p=Tree; taskkill.exe /F /PID $p.Id 2>&1; "$LASTEXITCODE left $(Started $p.Id) $(Pings)"',
  );
  await ask(
    'own',
    '$p=Tree; "before $(Pings)"; $of=Parents; "parents $($of.Count) of $($of[$p.Id]) $PID"; End-Tree $p.Id; "left $(Started $p.Id) $(Pings)"',
  );
  await ask('cim', 'try{ @(Get-CimInstance Win32_Process -ErrorAction Stop).Count }catch{ "$_" }');
  await ask(
    'os',
    'try{ (Get-CimInstance Win32_OperatingSystem -ErrorAction Stop).TotalVisibleMemorySize }catch{ "$_" }',
  );
  await ask(
    'wmi create',
    'try{ (Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{CommandLine="cmd.exe /c exit"} -ErrorAction Stop).ReturnValue }catch{ "$_" }',
  );
  await ask(
    'ports',
    'try{ @(Get-NetTCPConnection -State Listen -ErrorAction Stop).Count }catch{ "$_" }',
  );
  await ask(
    'git',
    'git --version; $env:GIT_CONFIG_NOSYSTEM="1"; Set-Location $env:USERPROFILE; git init --quiet probe-repo; git -C probe-repo rev-parse --show-toplevel --show-object-format 2>&1; (Get-Acl probe-repo).Owner',
  );
  try {
    say(runs('taskkill.exe', '/F', '/IM', 'ping.exe').slice(0, 200));
  } catch {
    say('no ping left');
  }
  host.close();
});
