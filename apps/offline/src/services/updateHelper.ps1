param(
  [Parameter(Mandatory = $true)][string]$ArchivePath,
  [Parameter(Mandatory = $true)][string]$ExecutablePath,
  [Parameter(Mandatory = $true)][string]$ExecutableName,
  [Parameter(Mandatory = $true)][string]$WorkingDirectory,
  [Parameter(Mandatory = $true)][int]$ParentProcessId,
  [Parameter(Mandatory = $true)][string]$UpdateDirectory,
  [Parameter(Mandatory = $true)][string]$ErrorLogPath
)

$ErrorActionPreference = "Stop"
$stagedPath = Join-Path $UpdateDirectory $ExecutableName
$backupPath = Join-Path $UpdateDirectory "previous.exe"
$statusMessage = "Update helper started; waiting for the current process to exit."
$oldExecutableMoved = $false
$preserveUpdateDirectory = $false
$parentProcessExited = $false

try {
  [System.IO.File]::WriteAllText(
    $ErrorLogPath,
    $statusMessage,
    [System.Text.Encoding]::UTF8
  )

  $parentProcess = Get-Process `
    -Id $ParentProcessId `
    -ErrorAction SilentlyContinue
  if ($parentProcess) {
    try {
      if (-not $parentProcess.WaitForExit(30000)) {
        throw "The current app process did not exit within 30 seconds."
      }
    } finally {
      $parentProcess.Dispose()
    }
  }
  $parentProcessExited = $true

  $statusMessage = "Current process exited; validating and extracting the release ZIP."
  [System.IO.File]::WriteAllText(
    $ErrorLogPath,
    $statusMessage,
    [System.Text.Encoding]::UTF8
  )

  Add-Type -AssemblyName System.IO.Compression
  Add-Type -AssemblyName System.IO.Compression.FileSystem
  $archive = [System.IO.Compression.ZipFile]::OpenRead($ArchivePath)
  try {
    if ($archive.Entries.Count -ne 1) {
      throw "The release ZIP must contain exactly one file."
    }

    $entry = $archive.Entries[0]
    if ($entry.FullName -cne $ExecutableName -or $entry.Length -le 0) {
      throw "The release ZIP does not contain the expected executable at its root."
    }

    if ($entry.Length -gt 262144000) {
      throw "The executable exceeds the supported size."
    }

    $inputStream = $entry.Open()
    try {
      $outputStream = [System.IO.File]::Create($stagedPath)
      try {
        $inputStream.CopyTo($outputStream)
      } finally {
        $outputStream.Dispose()
      }
    } finally {
      $inputStream.Dispose()
    }
  } finally {
    $archive.Dispose()
  }

  if (-not (Test-Path -LiteralPath $ExecutablePath -PathType Leaf)) {
    throw "The current executable could not be found."
  }

  Move-Item -LiteralPath $ExecutablePath -Destination $backupPath
  $oldExecutableMoved = $true
  Move-Item -LiteralPath $stagedPath -Destination $ExecutablePath

  $statusMessage = "Starting the updated executable and checking startup."
  [System.IO.File]::WriteAllText(
    $ErrorLogPath,
    $statusMessage,
    [System.Text.Encoding]::UTF8
  )

  $newProcess = Start-Process `
    -FilePath $ExecutablePath `
    -WorkingDirectory $WorkingDirectory `
    -PassThru
  Start-Sleep -Seconds 5
  $newProcess.Refresh()
  if ($newProcess.HasExited) {
    throw "The updated executable exited during startup."
  }

  try {
    Remove-Item -LiteralPath $backupPath -Force
  } catch {
    Write-Warning "Could not remove the previous executable backup: $_"
  }
  Remove-Item -LiteralPath $ErrorLogPath -Force -ErrorAction SilentlyContinue
  Write-Output "Update installed successfully."
} catch {
  $updateError = $_
  if (
    $oldExecutableMoved -and
    (Test-Path -LiteralPath $backupPath -PathType Leaf)
  ) {
    try {
      if (Test-Path -LiteralPath $ExecutablePath -PathType Leaf) {
        Remove-Item -LiteralPath $ExecutablePath -Force
      }
      Move-Item -LiteralPath $backupPath -Destination $ExecutablePath
    } catch {
      $preserveUpdateDirectory = $true
      $updateError = "$updateError Rollback failed; backup remains at $backupPath. $_"
      Write-Warning "Could not restore the previous executable; backup remains at $backupPath. $_"
    }
  }

  $errorMessage = "Update failed. $updateError"
  if ($preserveUpdateDirectory) {
    $errorMessage += " The backup is preserved at $backupPath."
  } elseif (Test-Path -LiteralPath $ExecutablePath -PathType Leaf) {
    $errorMessage += " The previous executable was restored."
  }
  try {
    [System.IO.File]::WriteAllText(
      $ErrorLogPath,
      $errorMessage,
      [System.Text.Encoding]::UTF8
    )
  } catch {
    Write-Warning "Could not write the update error log: $_"
  }

  if (
    -not $preserveUpdateDirectory -and
    $parentProcessExited -and
    (Test-Path -LiteralPath $ExecutablePath -PathType Leaf)
  ) {
    try {
      Start-Process `
        -FilePath $ExecutablePath `
        -ArgumentList "--skip-update-check-once" `
        -WorkingDirectory $WorkingDirectory
    } catch {
      $errorMessage += " Could not restart the previous executable: $_"
      try {
        [System.IO.File]::WriteAllText(
          $ErrorLogPath,
          $errorMessage,
          [System.Text.Encoding]::UTF8
        )
      } catch {
        Write-Warning "Could not update the error log: $_"
      }
      Write-Warning "Could not restart the previous executable: $_"
    }
  }

  Write-Error $errorMessage
} finally {
  if (
    -not $preserveUpdateDirectory -and
    (Test-Path -LiteralPath $UpdateDirectory)
  ) {
    try {
      Remove-Item -LiteralPath $UpdateDirectory -Recurse -Force
    } catch {
      Write-Warning "Could not remove temporary update files: $_"
    }
  }
}
