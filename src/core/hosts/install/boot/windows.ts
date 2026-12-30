import { psq } from '../../windows/shell';
import { SIGN, taskArguments, taskOf, type BootPlan } from './plan';

/** Registers the scheduled task of a Windows host, and removes it (L24b §5.33.5). */

const PLACE = (namespace: string) => `
$own=Join-Path (Join-Path $root 'n') ${psq(namespace)}
$script=Join-Path $own 'boot.ps1'
function Ours([string]$path){
  if(-not (Find $path)){ return $true }
  (Plain-File $path) -and [IO.File]::ReadAllText($path).Contains(${psq(SIGN)})
}
`;

/** The functions that need the scheduler of Windows. A test replaces them elsewhere. */
export const SCHEDULER = `function Add-Task([string]$name,[string]$line,[string]$who,[bool]$atStart){
  $what=New-ScheduledTaskAction -Execute 'powershell.exe' -Argument $line
  $how=New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew -RestartCount 5 -RestartInterval ([TimeSpan]::FromMinutes(1))
  if($atStart){
    $when=New-ScheduledTaskTrigger -AtStartup
    $as=New-ScheduledTaskPrincipal -UserId $who -LogonType S4U
  }else{
    $when=New-ScheduledTaskTrigger -AtLogOn -User $who
    $as=New-ScheduledTaskPrincipal -UserId $who -LogonType Interactive
  }
  $null=Register-ScheduledTask -TaskPath '\\Koda\\' -TaskName $name -Action $what -Trigger $when -Principal $as -Settings $how -Force
}
function Find-Task([string]$name){ Get-ScheduledTask -TaskPath '\\Koda\\' -TaskName $name -ErrorAction SilentlyContinue }
function Starts-At-Boot([string]$name){ [bool]((Find-Task $name).Triggers | Where-Object { $_.CimClass.CimClassName -eq 'MSFT_TaskBootTrigger' }) }
function Drop-Task([string]$name){ Unregister-ScheduledTask -TaskPath '\\Koda\\' -TaskName $name -Confirm:$false }
function Who-Am-I { [Security.Principal.WindowsIdentity]::GetCurrent().Name }
`;

/** One that an administrator made to start with the host stays as it is. */
export function installWindows(namespace: string, { files }: BootPlan): string {
  const [script] = files;
  if (!script) throw new RangeError('boot plan');
  return `${PLACE(namespace)}${SCHEDULER}
if(-not (Plain-Folder $own)){ Die 'missing' }
if(-not (Ours $script)){ Die 'not_ours' }
[IO.File]::WriteAllText("$script.tmp",${psq(script.text)})
Put-In "$script.tmp" $script
$me=Who-Am-I
$name=${psq(taskOf(namespace))}
if((Find-Task $name) -and (Starts-At-Boot $name)){ Say "ok boot $me"; exit 0 }
foreach($early in $true,$false){
  try{ Add-Task $name ${psq(taskArguments(script.path))} $me $early }catch{ continue }
  Say ('ok '+$(if($early){'boot'}else{'login'})+" $me")
  exit 0
}
Die 'not_enabled'
`;
}

export const removeWindows = (namespace: string): string => `${PLACE(namespace)}${SCHEDULER}
$name=${psq(taskOf(namespace))}
if(Find-Task $name){ Drop-Task $name; if(Find-Task $name){ Die 'denied' } }
if((Find $script) -and (Plain-Folder $own)){ Clear-Tree $script }
Say 'ok'
`;
