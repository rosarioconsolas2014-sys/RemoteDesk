param(
  [switch]$Enable,
  [switch]$Disable
)

$taskName = "RemoteDeskAgent"
$agentDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$agentScript = Join-Path $agentDir "agent.js"

if ($Disable) {
  Unregister-ScheduledTask -TaskName $taskName -Confirm:$false -ErrorAction SilentlyContinue
  Write-Host "Inicio automatico de RemoteDesk deshabilitado."
  exit 0
}

if ($Enable) {
  $nodeExe = (Get-Command node).Source
  $action = New-ScheduledTaskAction -Execute $nodeExe -Argument "`"$agentScript`"" -WorkingDirectory $agentDir
  $trigger = New-ScheduledTaskTrigger -AtLogOn
  $settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1)
  Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Settings $settings -Description "Servicio de asistencia remota RemoteDesk" -Force | Out-Null
  Write-Host "Inicio automatico de RemoteDesk habilitado correctamente."
}
