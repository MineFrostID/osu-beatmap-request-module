param(
  [Parameter(Mandatory = $true)][string]$HelperPath,
  [Parameter(Mandatory = $true)][string]$ArchivePath,
  [Parameter(Mandatory = $true)][string]$ExecutablePath,
  [Parameter(Mandatory = $true)][string]$ExecutableName,
  [Parameter(Mandatory = $true)][string]$WorkingDirectory,
  [Parameter(Mandatory = $true)][int]$ParentProcessId,
  [Parameter(Mandatory = $true)][string]$UpdateDirectory,
  [Parameter(Mandatory = $true)][string]$ErrorLogPath
)

$ErrorActionPreference = "Stop"
$helperArguments = @(
  "-NoProfile",
  "-NonInteractive",
  "-ExecutionPolicy",
  "Bypass",
  "-File",
  $HelperPath,
  $ArchivePath,
  $ExecutablePath,
  $ExecutableName,
  $WorkingDirectory,
  [string]$ParentProcessId,
  $UpdateDirectory,
  $ErrorLogPath
)
$quotedArguments = $helperArguments | ForEach-Object {
  '"' + $_.Replace('"', '\"') + '"'
}

Start-Process `
  -FilePath (Join-Path $PSHOME "powershell.exe") `
  -ArgumentList ($quotedArguments -join " ") `
  -WindowStyle Hidden
