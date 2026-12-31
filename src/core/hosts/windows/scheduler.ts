/**
 * Tasks of Windows, through the object of its scheduler. The commands that PowerShell has for them
 * ask WMI, and WMI answers no user of an SSH session who is not an administrator (R5578).
 */
export const SCHEDULE = `function Scheduler { $service=New-Object -ComObject Schedule.Service; $service.Connect(); $service }
# One that runs PowerShell with these words, as long as it takes, on a battery too.
function New-Task($service,[string]$line){
  $task=$service.NewTask(0)
  $task.Settings.DisallowStartIfOnBatteries=$false
  $task.Settings.StopIfGoingOnBatteries=$false
  $task.Settings.ExecutionTimeLimit='PT0S'
  $what=$task.Actions.Create(0)
  $what.Path='powershell.exe'
  $what.Arguments=$line
  $task
}
function Is-Missing($failure){
  $at=$failure.Exception
  while($at.InnerException){ $at=$at.InnerException }
  ($at.HResult -band 0xffff) -in 2,3
}
`;

/** `RegisterTaskDefinition`: how a task gets its user, without a password in either case. */
export const LOGON = { withoutSession: 2, inSession: 3 } as const;
