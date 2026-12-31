/**
 * Pieces of the scripts that a Windows host runs (L24b §5.30). They run in Windows PowerShell 5.1
 * and in 7. Everything they say is written as UTF-8 bytes, since the console of a host has a code
 * page of its own. A path crosses the link as Windows writes it, through `Native` and `Wire`.
 */

/** One text for PowerShell, whatever it holds. It also reads curly quotes as quotes. */
export const psq = (text: string): string =>
  "'" + text.replace(/['\u2018\u2019\u201a\u201b]/g, '$&$&') + "'";

export const psList = (texts: readonly string[]): string => `@(${texts.map(psq).join(',')})`;

/** `$kodaIn` is the input after the line of the script. The bootstrap opened it. */
export const COMMON = `$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
$Text=New-Object Text.UTF8Encoding $false
$Out=[Console]::OpenStandardOutput()
$Err=[Console]::OpenStandardError()
function Native([string]$path){ $path }
function Wire([string]$path){ $path }
function Own-Sid { [Security.Principal.WindowsIdentity]::GetCurrent().User.Value }
function Put($to,[string]$words){ $bytes=$Text.GetBytes($words); $to.Write($bytes,0,$bytes.Length); $to.Flush() }
# Microseconds since 1970. A division of two large numbers would round.
function Micros([DateTime]$at){ $ticks=$at.ToUniversalTime().Ticks-621355968000000000; [long](($ticks-$ticks%10)/10) }
function Started([int]$id){ try{ [string](Micros (Get-Process -Id $id).StartTime) }catch{ '' } }
function Is-Link($item){ ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0 }
function Words([string]$path){
  try{ $file=New-Object IO.FileStream $path,'Open','Read','ReadWrite,Delete' }catch{ return '' }
  try{ (New-Object IO.StreamReader $file).ReadToEnd().Trim() }finally{ $file.Dispose() }
}
`;

/** Folders of this desktop that nobody else enters. */
export const FOLDERS = `function Folder([string]$path){
  if(-not (Test-Path -LiteralPath $path)){ $null=[IO.Directory]::CreateDirectory($path) }
  $item=Get-Item -LiteralPath $path -Force
  if(-not $item.PSIsContainer -or (Is-Link $item)){ throw 'koda-link' }
}
function Secure([string]$path){
  $null=& icacls.exe $path '/inheritance:r' '/grant:r' ('*'+(Own-Sid)+':(OI)(CI)F') '*S-1-5-18:(OI)(CI)F' '/Q'
  if($LASTEXITCODE -ne 0){ throw 'koda-acl' }
}
# A link goes, and never what it leads to.
function Remove-Tree([string]$path){
  try{ $item=Get-Item -LiteralPath $path -Force }catch{ return }
  if($item.PSIsContainer){
    if(-not (Is-Link $item)){ foreach($one in [IO.Directory]::GetFileSystemEntries($path)){ Remove-Tree $one } }
    [IO.Directory]::Delete($path,$false)
  }else{
    if($item.Attributes -band [IO.FileAttributes]::ReadOnly){ $item.Attributes='Normal' }
    [IO.File]::Delete($path)
  }
}
# Something may hold a file for a moment: a scanner, or a program that is about to end.
function Again([scriptblock]$work){
  for($try=1;;$try++){ try{ & $work; return }catch{ if($try -ge 10){ throw }; Start-Sleep -Milliseconds 300 } }
}
function Why($failure){
  $words="$failure"
  if($words -match '^koda-(\\w+)$'){ return $Matches[1] }
  $code=$failure.Exception
  while($code.InnerException){ $code=$code.InnerException }
  if(($code.HResult -band 0xffff) -in 39,112){ return 'disk_full' }
  if($code -is [UnauthorizedAccessException]){ return 'denied' }
  'failed'
}
`;
