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
    'x64'   = 'f691be7921d1e32d13307f3ed4ef16958d2ea36b69586c5a51043cbd220ca825'
    'arm64' = '9f698fb1ce34f5441dda74f36bc1cc3a8ccc0b602117db17fc6c96544d6ed0ac'
    'x86'   = '028b5b7034737b404997f65a9f594100d8cd39e0f138e0aaa56f2c991d16909d'
  }
  # A 32-bit PowerShell on 64-bit Windows names the real processor in the second variable.
  $cpu = $env:PROCESSOR_ARCHITEW6432
  if (-not $cpu) { $cpu = $env:PROCESSOR_ARCHITECTURE }
  $arch = switch ($cpu) { 'AMD64' { 'x64' } 'ARM64' { 'arm64' } default { 'x86' } }

  Write-Host ''
  Write-Host 'Jesan Backup boshano hocche...'
  New-Item -ItemType Directory -Force -Path $app | Out-Null

  $node = Join-Path $app "node-$nodeVersion-$arch.exe"
  if (-not (Test-Path $node)) {
    $part = "$node.part"
    Invoke-WebRequest -UseBasicParsing "https://nodejs.org/dist/$nodeVersion/win-$arch/node.exe" -OutFile $part
    $sha = [Security.Cryptography.SHA256]::Create()
    $stream = [IO.File]::OpenRead($part)
    try { $sum = [BitConverter]::ToString($sha.ComputeHash($stream)).Replace('-', '') } finally { $stream.Dispose() }
    if ($sum -ne $sums[$arch]) {
      Remove-Item $part
      throw 'Node.js download ta thik moto asheni. Abar cheshta korun.'
    }
    Move-Item -Force $part $node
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
