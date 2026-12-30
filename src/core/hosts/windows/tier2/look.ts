/** `proc`, `ports` and `watch` in PowerShell (L24b §5.30). */

export const PROC = `$r=ConvertFrom-Json (Read-Text $kodaIn)
$when=Started $r.pid
if($when){ Answer @{pid=[long]$r.pid;created=[long]$when} }else{ Answer @{pid=$null;created=$null} }
`;

export const PORTS = `$null=Read-Text $kodaIn
$sockets=New-Object Collections.ArrayList
foreach($one in @(Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue)){
  $null=$sockets.Add(@{address="$($one.LocalAddress)";port=[int]$one.LocalPort;pid=[long]$one.OwningProcess})
}
$parents=New-Object Collections.ArrayList
foreach($one in Get-CimInstance Win32_Process -Property ProcessId,ParentProcessId,Name){
  $null=$parents.Add(@([long]$one.ProcessId,[long]$one.ParentProcessId,$one.Name))
}
Answer @{sockets=$sockets;parents=$parents}
`;

/**
 * The host compares its own files, so no list of them crosses the link. A link is one entry and
 * nobody looks behind it.
 */
export const WATCH = `$r=ConvertFrom-Json (Read-Text $kodaIn)
$root=Native $r.roots[0]
$every=[Math]::Max(500,[int]$r.everyMs)
function Entries {
  $seen=New-Object 'Collections.Generic.Dictionary[string,string]'
  $left=New-Object Collections.Generic.Stack[string]
  $left.Push($root)
  while($left.Count){
    $folder=$left.Pop()
    try{ $all=(New-Object IO.DirectoryInfo $folder).GetFileSystemInfos() }catch{ continue }
    foreach($item in $all){
      $name=$item.FullName.Substring($root.Length).TrimStart('\\','/')
      $size=0
      if($item -is [IO.FileInfo]){ $size=$item.Length }
      elseif(-not (Is-Link $item)){ if($item.Name -ne '.git'){ $left.Push($item.FullName) }; $size=-1 }
      $seen[$name]="$($item.LastWriteTimeUtc.Ticks) $size"
    }
  }
  ,$seen
}
if(-not [IO.Directory]::Exists($root)){ Answer @{error='not_found';code=0}; exit 1 }
$rest=New-Object byte[] 256
$leaving=$kodaIn.ReadAsync($rest,0,256)
$before=Entries
Answer @{ready=$true}
while($true){
  if($leaving.Wait([int][Math]::Max($every,$before.Count/2))){ if($leaving.Result -eq 0){ exit 0 }; $leaving=$kodaIn.ReadAsync($rest,0,256) }
  if(-not [IO.Directory]::Exists($root)){ Answer @{root=0;gone=$true}; exit 0 }
  $now=Entries
  $changes=New-Object Collections.ArrayList
  foreach($name in $now.Keys){
    if(-not $before.ContainsKey($name)){ $null=$changes.Add(@('add',$name)) }
    elseif($before[$name] -ne $now[$name] -and -not $now[$name].EndsWith(' -1')){ $null=$changes.Add(@('change',$name)) }
  }
  foreach($name in $before.Keys){ if(-not $now.ContainsKey($name)){ $null=$changes.Add(@('remove',$name)) } }
  $before=$now
  if($changes.Count -gt 1000){ Answer @{root=0;lost=$true} }
  elseif($changes.Count){ Answer @{root=0;changes=$changes} }
}
`;
