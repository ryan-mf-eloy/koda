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
  const connect = '$s=New-Object -ComObject Schedule.Service; $s.Connect(); ';
  await ask(
    'com',
    connect +
      '"$($s.Connected) $($s.TargetServer) $($s.ConnectedUser)"; $s.GetFolder("\\").GetFolders(0) | % { $_.Path }; $s.GetFolder("\\").GetTasks(1) | % { $_.Path } | Select-Object -First 5; try{ $s.GetFolder("\\Koda") }catch{ "none $_ $($_.Exception.HResult)" }',
  );
  const task = (
    kind: string,
    trigger: string,
  ) => `$d=$s.NewTask(0); $d.Settings.DisallowStartIfOnBatteries=$false; $d.Settings.ExecutionTimeLimit="PT0S"
$a=$d.Actions.Create(0); $a.Path='powershell.exe'; $a.Arguments='-NoProfile -Command "[IO.File]::WriteAllText($env:USERPROFILE+''\\probe-task.txt'',''ran'')"'
${trigger}
$me=[Security.Principal.WindowsIdentity]::GetCurrent().Name
try{ $f=$s.GetFolder('\\Koda') }catch{ try{ $f=$s.GetFolder('\\').CreateFolder('Koda') }catch{ "folder $_"; $f=$s.GetFolder('\\') } }
try{ $t=$f.RegisterTaskDefinition('probe',$d,6,$me,$null,${kind}); "made $($t.Path) $($t.State)"; $null=$t.Run($null); Start-Sleep -Seconds 4; "result $($t.LastTaskResult) $(Test-Path (Join-Path $env:USERPROFILE 'probe-task.txt'))"; Remove-Item (Join-Path $env:USERPROFILE 'probe-task.txt') -ErrorAction SilentlyContinue }catch{ "not made $_ $($_.Exception.HResult)" }
"there $(@($f.GetTasks(1) | % { $_.Path }) -join ',')"
try{ $f.DeleteTask('probe',0); 'dropped' }catch{ "not dropped $_" }
try{ $s.GetFolder('\\').DeleteFolder('Koda',0); 'folder gone' }catch{ "folder stays $_" }`;
  await ask('com s4u plain', connect + task('2', ''));
  await ask('com s4u boot', connect + task('2', '$null=$d.Triggers.Create(8)'));
  await ask(
    'com login',
    connect +
      task(
        '3',
        '$g=$d.Triggers.Create(9); $g.UserId=[Security.Principal.WindowsIdentity]::GetCurrent().Name',
      ),
  );
  await ask(
    'schtasks',
    'schtasks.exe /Query /TN "\\Koda\\none" 2>&1; "$LASTEXITCODE"; schtasks.exe /Create /F /SC ONLOGON /TN koda-probe2 /TR "cmd.exe /c exit" 2>&1; "$LASTEXITCODE"; schtasks.exe /Create /F /SC ONCE /ST 23:59 /TN koda-probe3 /TR "cmd.exe /c exit" 2>&1; "$LASTEXITCODE"; schtasks.exe /Delete /F /TN koda-probe3 2>&1; "$LASTEXITCODE"',
  );
  await ask(
    'cmdlets',
    'try{ Get-ScheduledTask -TaskPath "\\Koda\\" -TaskName none -ErrorAction SilentlyContinue; "nothing" }catch{ "threw $_" }',
  );
  await ask('netstat', 'netstat.exe -ano -p TCP | Select-Object -First 12; "$LASTEXITCODE"');
  await ask(
    'iphlp',
    '$n=Native-Call "iphlpapi.dll" "GetExtendedTcpTable" ([uint32]) ([type[]]@([byte[]],[int].MakeByRefType(),[bool],[int],[int],[int])); $size=0; $null=$n::GetExtendedTcpTable($null,[ref]$size,$false,2,3,0); $b=New-Object byte[] $size; $r=$n::GetExtendedTcpTable($b,[ref]$size,$false,2,3,0); "$r $size $([BitConverter]::ToInt32($b,0))"; for($i=0;$i -lt 5;$i++){ $at=4+24*$i; "$([BitConverter]::ToInt32($b,$at)) $($b[$at+4]).$($b[$at+5]).$($b[$at+6]).$($b[$at+7]):$($b[$at+8]*256+$b[$at+9]) $([BitConverter]::ToInt32($b,$at+20))" }',
  );
  await ask(
    'iphlp6',
    '$n=Native-Call "iphlpapi.dll" "GetExtendedTcpTable" ([uint32]) ([type[]]@([byte[]],[int].MakeByRefType(),[bool],[int],[int],[int])); $size=0; $null=$n::GetExtendedTcpTable($null,[ref]$size,$false,23,3,0); $b=New-Object byte[] $size; $r=$n::GetExtendedTcpTable($b,[ref]$size,$false,23,3,0); "$r $size $([BitConverter]::ToInt32($b,0))"; for($i=0;$i -lt 3;$i++){ $at=4+56*$i; "$([Net.IPAddress]::new([byte[]]$b[$at..($at+15)])) $($b[$at+20]*256+$b[$at+21]) state $([BitConverter]::ToInt32($b,$at+48)) pid $([BitConverter]::ToInt32($b,$at+52))" }',
  );
  await ask(
    'memory',
    '$n=Native-Call "kernel32.dll" "GlobalMemoryStatusEx" ([bool]) ([type[]]@([byte[]])); $b=New-Object byte[] 64; $b[0]=64; "$($n::GlobalMemoryStatusEx($b)) $([BitConverter]::ToInt32($b,4)) $([BitConverter]::ToUInt64($b,8)) $([BitConverter]::ToUInt64($b,16))"',
  );
  await ask(
    'times',
    '$n=Native-Call "kernel32.dll" "GetSystemTimes" ([bool]) ([type[]]@([byte[]],[byte[]],[byte[]])); $i=New-Object byte[] 8; $k=New-Object byte[] 8; $u=New-Object byte[] 8; "$($n::GetSystemTimes($i,$k,$u)) $([BitConverter]::ToUInt64($i,0)) $([BitConverter]::ToUInt64($k,0)) $([BitConverter]::ToUInt64($u,0))"',
  );
  await ask(
    'drive',
    '$drive=Get-PSDrive -PSProvider FileSystem -Name $env:USERPROFILE.Substring(0,1); "$($drive.Free) $($drive.Used)"',
  );
  await ask(
    'names',
    '@(Get-Process | Select-Object -First 200 | % { "$($_.Id) $($_.ProcessName)" }).Count; (Parents).Count',
  );
  const { windows } = await host.driver.traits();
  say(`traits ${JSON.stringify(windows)}`);
  await ask(
    'git codes',
    'Set-Location $env:USERPROFILE; git init --quiet probe-repo; git -C probe-repo remote get-url --end-of-options origin 2>&1; "$LASTEXITCODE"; (Get-Command git).Source',
  );
  const run = async (argv: string[]) => {
    const channel = await host.driver.run(
      { argv, cwd: host.driver.home, env: {} },
      { class: 'short' },
    );
    channel.stdout.resume();
    channel.stderr.resume();
    say(`run ${argv.join(' ').slice(0, 90)}: ${JSON.stringify(await channel.exited)}`);
  };
  await run(['cmd.exe', '/d', '/c', 'exit', '2']);
  await run(['cmd.exe', '/d', '/c', 'exit', '7']);
  await run(['git.exe', '-C', 'probe-repo', 'remote', 'get-url', '--end-of-options', 'origin']);
  try {
    say(runs('taskkill.exe', '/F', '/IM', 'ping.exe').slice(0, 200));
  } catch {
    say('no ping left');
  }
  host.close();
});
