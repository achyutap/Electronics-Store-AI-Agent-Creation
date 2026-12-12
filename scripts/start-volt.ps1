<#
  Starts everything the Volt app + Assistant needs, clean, with one command:
    9router (AI router)  ->  fake SMTP  ->  AI engine  ->  Metro  ->  phone/emulator port forwards (+ app)

  Usage (or just double-click start-volt.cmd / stop-volt.cmd in the repo root):
    .\scripts\start-volt.ps1           start everything (stops old copies first)
    .\scripts\start-volt.ps1 -Build    same, and also build + install the app on the phone (npm run android)
    .\scripts\start-volt.ps1 -Stop     stop everything this script starts

  Each service runs in its own minimized window titled "Volt - ..." so you can read its log.
  Keys are read from your user environment variables (setx) and never printed.
#>
param([switch]$Build, [switch]$Stop)

$ErrorActionPreference = 'Continue'
$Repo   = Split-Path -Parent $PSScriptRoot
$Engine = Join-Path (Split-Path -Parent $Repo) 'AI-agent-engine'
$Py     = Join-Path $Engine '.venv\Scripts\python.exe'
$Config = Join-Path $Repo 'ai-agent\agent.yaml'

function Say($msg, $color = 'Gray') { Write-Host $msg -ForegroundColor $color }
function Ok($msg)   { Write-Host "  [ok]   $msg" -ForegroundColor Green }
function Bad($msg)  { Write-Host "  [FAIL] $msg" -ForegroundColor Red }
function Warn($msg) { Write-Host "  [!]    $msg" -ForegroundColor Yellow }

function Test-Url($url, $timeout = 3) {
  try { $r = Invoke-WebRequest $url -UseBasicParsing -TimeoutSec $timeout; return $r.Content } catch { return $null }
}
function Wait-Url($url, $seconds) {
  $end = (Get-Date).AddSeconds($seconds)
  while ((Get-Date) -lt $end) { $c = Test-Url $url; if ($c) { return $c }; Start-Sleep -Seconds 2 }
  return $null
}
function Test-Port($port) { [bool](Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue) }

# Stop only our own services, recognised by their command line (never anything else).
function Stop-Volt {
  $patterns = @(
    @{ name = 'AI engine';   re = 'AI-agent-engine.*-m server|-m server --host 127\.0\.0\.1 --port 8000' },
    @{ name = 'fake SMTP';   re = 'aiosmtpd' },
    @{ name = '9router';     re = '9router' },
    @{ name = 'Metro';       re = 'Electronic_store.*react-native.*start' }
  )
  $procs = Get-CimInstance Win32_Process | Where-Object { $_.ProcessId -ne $PID -and $_.CommandLine }
  foreach ($p in $patterns) {
    $hits = $procs | Where-Object { $_.CommandLine -match $p.re }
    foreach ($h in $hits) { & taskkill /T /F /PID $h.ProcessId 2>$null | Out-Null }
    if ($hits) { Say "  stopped $($p.name)" }
  }
  # the service windows this script opened
  Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -match 'VOLT-SERVICE' -and $_.ProcessId -ne $PID } |
    ForEach-Object { & taskkill /T /F /PID $_.ProcessId 2>$null | Out-Null }
  Start-Sleep -Seconds 2
}

# Opens a minimized PowerShell window that runs $command (it inherits this script's environment).
function Start-Service2($title, $workdir, $command) {
  $full = "`$Host.UI.RawUI.WindowTitle = 'Volt - $title'; # VOLT-SERVICE`n Set-Location '$workdir'; $command"
  $enc = [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($full))
  Start-Process powershell -ArgumentList '-NoExit', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', $enc -WindowStyle Minimized | Out-Null
}

Say "`n=== Volt: stopping old copies ===" Cyan
Stop-Volt
if ($Stop) { Say "Everything stopped.`n" Green; return }

# Keys from user environment variables (setx), so this works even in an old terminal.
foreach ($v in 'GEMINI_API_KEY', 'GROQ_API_KEY', 'VOLT_AGENT_KEY', 'VOLT_AGENT_SA', 'NINEROUTER_API_KEY') {
  $val = [Environment]::GetEnvironmentVariable($v, 'User')
  if ($val) { Set-Item "env:$v" $val } elseif ($v -ne 'GROQ_API_KEY') { Warn "$v is not set (see ai-agent\README.md)" }
}
$env:AGENT_CONFIG = $Config
$env:AGENT_API_KEY = $env:VOLT_AGENT_KEY
$env:PYTHONUNBUFFERED = '1'

Say "`n=== Checks ===" Cyan
if (-not (Test-Path $Py)) { Bad "engine not found at $Engine (expected .venv inside it)"; return }
Ok "engine found"
docker info *> $null
if ($LASTEXITCODE -ne 0) {
  Say "  starting Docker Desktop (needed for charts/CSV)..."
  $dd = 'C:\Program Files\Docker\Docker\Docker Desktop.exe'
  if (Test-Path $dd) { Start-Process $dd | Out-Null }
  $end = (Get-Date).AddSeconds(150)
  do { Start-Sleep -Seconds 5; docker info *> $null } while ($LASTEXITCODE -ne 0 -and (Get-Date) -lt $end)
}
if ($LASTEXITCODE -eq 0) { Ok "Docker running" } else { Warn "Docker is not running: charts and CSV files won't work" }

Say "`n=== Starting services ===" Cyan
Start-Service2 '9router' $Repo '9router --no-browser --skip-update --host 127.0.0.1'
if (Wait-Url 'http://127.0.0.1:20128/v1/models' 60) { Ok "9router        http://127.0.0.1:20128/dashboard" } else { Warn "9router did not start: the engine will use Gemini directly" }

Start-Service2 'fake email (SMTP)' $Engine "& '$Py' -m aiosmtpd -n -l localhost:1025"
Start-Service2 'AI engine' $Engine "& '$Py' -m server --host 127.0.0.1 --port 8000"
Start-Service2 'Metro (app bundler)' $Repo 'npm start'

$h = Wait-Url 'http://127.0.0.1:8000/health' 90
if ($h) {
  if ($h -match '"available":\s*true') { Ok "AI engine      http://127.0.0.1:8000/health  (sandbox ready)" }
  else { Warn "AI engine is up but the sandbox is not available (is Docker running?)" }
} else { Bad "AI engine did not start: open the 'Volt - AI engine' window to see why" }
$end = (Get-Date).AddSeconds(20); while (-not (Test-Port 1025) -and (Get-Date) -lt $end) { Start-Sleep 1 }
if (Test-Port 1025) { Ok "fake email     localhost:1025 (emails are printed in its window)" } else { Bad "fake email server did not start" }
if (Wait-Url 'http://127.0.0.1:8081/status' 90) { Ok "Metro          http://127.0.0.1:8081" } else { Bad "Metro did not start" }

Say "`n=== Phone / emulator ===" Cyan
$devices = (& adb devices 2>$null) | Select-String -Pattern '\tdevice$'
if (-not $devices) {
  Warn "no phone or emulator connected. Plug in the phone (USB debugging on) or start the emulator, then run this again."
} else {
  & adb reverse tcp:8000 tcp:8000 | Out-Null
  & adb reverse tcp:8081 tcp:8081 | Out-Null
  Ok "port forwards set (app -> engine 8000, app -> Metro 8081)"
  if ($Build) {
    Say "  building and installing the app (first time takes a few minutes)..."
    Push-Location $Repo; npm run android -- --no-packager; Pop-Location
  } else {
    & adb shell am start -n com.volt.store/com.volt.MainActivity *> $null
    Ok "app opened on the device (use -Build if it isn't installed yet)"
  }
}

Say "`nAll set. Service windows are minimized on the taskbar ('Volt - ...'). To stop everything: stop-volt.cmd`n" Green
