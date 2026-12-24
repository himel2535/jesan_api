# Installs the Jesan backup program on Windows. In PowerShell:
#   irm https://github.com/himel2535/jesan_api/releases/download/pc-backup/install.ps1 | iex
# Everything goes into this user's own folder; no administrator rights are needed.
# Only plain ASCII here: Windows PowerShell 5.1 reads the script in the computer's own code page.
& {
  $ErrorActionPreference = 'Stop'
  $ProgressPreference = 'SilentlyContinue'
  [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12

  $source = $env:JESAN_BACKUP_SOURCE
  if (-not $source) { $source = 'https://github.com/himel2535/jesan_api/releases/download/pc-backup' }
  $app = Join-Path $env:LOCALAPPDATA 'JesanBackup'
  $task = 'Jesan Backup'

  # Node.js from its own maker, checked against the published checksum.
  $nodeVersion = 'v22.24.0'
  $sums = @{
    'x64'   = '4263b6f719b291ceec663d4416100e745429f3981e76eb97d362409e635e3366'
    'arm64' = '05f458a6f16a9f035b1ee8e007416892b081fc3e3ce89f8f60feba99a8efae61'
    'x86'   = '84d57b85e8e4feb8331359194863713979278f5d27e1c50a2cd9a83aacfb532d'
  }
  # A 32-bit PowerShell on 64-bit Windows names the real processor in the second variable.
  $cpu = $env:PROCESSOR_ARCHITEW6432
  if (-not $cpu) { $cpu = $env:PROCESSOR_ARCHITECTURE }
  $arch = switch ($cpu) { 'AMD64' { 'x64' } 'ARM64' { 'arm64' } default { 'x86' } }

  Write-Host ''
  Write-Host 'Jesan Backup boshano hocche...'
  New-Item -ItemType Directory -Force -Path $app | Out-Null

  $nodeName = "node-$nodeVersion-win-$arch"
  $node = Join-Path $app "$nodeName\node.exe"
  if (-not (Test-Path $node)) {
    $zip = Join-Path $app 'node.zip'
    Invoke-WebRequest -UseBasicParsing "https://nodejs.org/dist/$nodeVersion/$nodeName.zip" -OutFile $zip
    if ((Get-FileHash $zip -Algorithm SHA256).Hash -ne $sums[$arch]) {
      Remove-Item $zip
      throw 'Node.js download ta thik moto asheni. Abar cheshta korun.'
    }
    Expand-Archive -Path $zip -DestinationPath $app -Force
    Remove-Item $zip
  }
  $launcher = Join-Path $app 'launcher.mjs'
  Invoke-WebRequest -UseBasicParsing "$source/launcher.mjs" -OutFile $launcher

  & $node $launcher setup
  if ($LASTEXITCODE -ne 0) { throw 'Boshano sesh hoyni. Uporer lekha ta dekhun, tarpor abar cheshta korun.' }

  # Every half hour the program looks whether a backup is owed, so a PC that was off or offline
  # at the chosen time catches up. conhost --headless keeps a black window from flashing up.
  $action = New-ScheduledTaskAction -Execute (Join-Path $env:SystemRoot 'System32\conhost.exe') `
    -Argument "--headless `"$node`" `"$launcher`" check" -WorkingDirectory $app
  $user = [Security.Principal.WindowsIdentity]::GetCurrent().Name
  $triggers = @(
    (New-ScheduledTaskTrigger -AtLogOn -User $user),
    (New-ScheduledTaskTrigger -Once -At (Get-Date).Date -RepetitionInterval (New-TimeSpan -Minutes 30))
  )
  $settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries `
    -DontStopIfGoingOnBatteries -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Hours 2)
  $principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited
  Register-ScheduledTask -TaskName $task -Action $action -Trigger $triggers -Settings $settings `
    -Principal $principal -Force | Out-Null

  # A way to the files from the desktop.
  $folder = (Get-Content -Raw -Encoding UTF8 (Join-Path $app 'settings.json') | ConvertFrom-Json).folder
  try {
    $shortcut = (New-Object -ComObject WScript.Shell).CreateShortcut(
      (Join-Path ([Environment]::GetFolderPath('Desktop')) 'Jesan Backup.lnk'))
    $shortcut.TargetPath = $folder
    $shortcut.Save()
    Write-Host 'Desktop e "Jesan Backup" name shortcut ache.'
  } catch {
    Write-Host 'Desktop e shortcut banano jayni; file gulo uporer folder e ache.'
  }
  if (-not $env:JESAN_BACKUP_DATABASE_URL) { Invoke-Item $folder }
}
