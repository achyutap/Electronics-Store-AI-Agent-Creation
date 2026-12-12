<#
  Starts everything the Volt app + Assistant needs, clean, in ONE Windows Terminal window with tabs:
    Volt (control + status) | 9router | Email | Engine | Metro

  Usage (or double-click start-volt.cmd / stop-volt.cmd in the repo root):
    .\scripts\start-volt.ps1           start everything (stops old copies first)
    .\scripts\start-volt.ps1 -Build    same, and also build + install the app on the phone (npm run android)
    .\scripts\start-volt.ps1 -Stop     stop everything

  In the "Volt" tab press Q to stop everything (closing the window works too).
  A tab closes by itself when its service is stopped on purpose; if a service crashes its tab stays
  open so you can read the error. Keys come from your user environment variables (setx), never printed.
#>
param([switch]$Build, [switch]$Stop, [switch]$InTerminal)

$ErrorActionPreference = 'Continue'
$Repo    = Split-Path -Parent $PSScriptRoot
$Engine  = Join-Path $Repo 'ai-agent\engine'   # engine copy inside this repo
if (-not (Test-Path (Join-Path $Engine '.venv'))) { $Engine = Join-Path (Split-Path -Parent $Repo) 'AI-agent-engine' }  # older setup: engine next to the repo
$Py      = Join-Path $Engine '.venv\Scripts\python.exe'
$Config  = Join-Path $Repo 'ai-agent\agent.yaml'
$Router  = Join-Path $env:APPDATA 'npm\node_modules\9router\cli.js'
$GenFile = Join-Path $env:TEMP 'volt-services.gen'   # changes on every start; old tabs close when it does
$Wt      = (Get-Command wt.exe -ErrorAction SilentlyContinue).Source

# --- run inside Windows Terminal: re-launch this script there as the "Volt" tab ---------------------
if (-not $Stop -and -not $InTerminal -and $Wt) {
  $a = "-w volt new-tab --title Volt --suppressApplicationTitle powershell -NoProfile -ExecutionPolicy Bypass -File `"$PSCommandPath`" -InTerminal"
  if ($Build) { $a += ' -Build' }
  Start-Process $Wt -ArgumentList $a
  return
}

function Say($msg, $color = 'Gray') { Write-Host $msg -ForegroundColor $color }
function Ok($msg)   { Write-Host "  [ok]   $msg" -ForegroundColor Green }
function Bad($msg)  { Write-Host "  [FAIL] $msg" -ForegroundColor Red }
function Warn($msg) { Write-Host "  [!]    $msg" -ForegroundColor Yellow }
function Test-Url($url, $timeout = 3) {
  try { (Invoke-WebRequest $url -UseBasicParsing -TimeoutSec $timeout).Content } catch { $null }
}
function Wait-Url($url, $seconds) {
  $end = (Get-Date).AddSeconds($seconds)
  while ((Get-Date) -lt $end) { $c = Test-Url $url; if ($c) { return $c }; Start-Sleep -Seconds 2 }
  $null
}
function Test-Port($port) { [bool](Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue) }

# Stops only our own services, recognised by their command line (never anything else).
function Stop-Volt {
  Remove-Item $GenFile -ErrorAction SilentlyContinue        # tells old tabs this stop is on purpose
  $patterns = [ordered]@{
    'AI engine' = 'AI-agent-engine.*-m server|-m server --host (127\.0\.0\.1|0\.0\.0\.0) --port 8000'
    'Email'     = 'aiosmtpd'
    '9router'   = '9router'
    'Metro'     = 'Electronic_store.*react-native.*start'
  }
  $procs = Get-CimInstance Win32_Process | Where-Object { $_.ProcessId -ne $PID -and $_.CommandLine }
  foreach ($name in $patterns.Keys) {
    $hits = @($procs | Where-Object { $_.CommandLine -match $patterns[$name] })
    foreach ($h in $hits) { & taskkill /T /F /PID $h.ProcessId 2>$null | Out-Null }
    if ($hits.Count) { Say "  stopped $name" }
  }
  Start-Sleep -Seconds 2
}

# Opens one service as a tab in the Volt window (or a minimized window if Windows Terminal is missing).
function Start-Tab($title, $dir, $command) {
  $script = @"
`$Host.UI.RawUI.WindowTitle = 'Volt - $title'
foreach (`$v in 'GEMINI_API_KEY','GROQ_API_KEY','VOLT_AGENT_KEY','VOLT_AGENT_SA','NINEROUTER_API_KEY') {
  `$x = [Environment]::GetEnvironmentVariable(`$v, 'User'); if (`$x) { Set-Item "env:`$v" `$x } }
`$env:AGENT_CONFIG = '$Config'; `$env:AGENT_API_KEY = `$env:VOLT_AGENT_KEY; `$env:PYTHONUNBUFFERED = '1'
Set-Location '$dir'
Write-Host '--- $title ---' -ForegroundColor Cyan
$command
if ((Get-Content '$GenFile' -ErrorAction SilentlyContinue) -ne '$($script:Gen)') { exit 0 }
Write-Host "``n$title stopped unexpectedly (see the messages above). Press Enter to close this tab." -ForegroundColor Red
Read-Host | Out-Null
"@
  $enc = [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($script))
  if ($Wt) {
    Start-Process $Wt -ArgumentList "-w volt new-tab --title `"$title`" --suppressApplicationTitle powershell -NoProfile -ExecutionPolicy Bypass -EncodedCommand $enc"
  } else {
    Start-Process powershell -ArgumentList '-NoProfile', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', $enc -WindowStyle Minimized | Out-Null
  }
  Start-Sleep -Milliseconds 700
}

if ($InTerminal) { $Host.UI.RawUI.WindowTitle = 'Volt' }
Say "`n=== Volt: stopping old copies ===" Cyan
Stop-Volt
if ($Stop) { Say "Everything stopped.`n" Green; return }

$script:Gen = [guid]::NewGuid().ToString()
Set-Content $GenFile $script:Gen

Say "`n=== Checks ===" Cyan
if (-not (Test-Path $Py)) { Bad "engine not found at $Engine (expected .venv inside it)"; return }
Ok "engine found"
foreach ($v in 'GEMINI_API_KEY', 'VOLT_AGENT_KEY', 'VOLT_AGENT_SA', 'NINEROUTER_API_KEY') {
  if (-not [Environment]::GetEnvironmentVariable($v, 'User')) { Warn "$v is not set (see ai-agent\README.md)" }
}
docker info *> $null
if ($LASTEXITCODE -ne 0) {
  Say "  starting Docker Desktop (needed for charts/CSV)..."
  $dd = 'C:\Program Files\Docker\Docker\Docker Desktop.exe'
  if (Test-Path $dd) { Start-Process $dd | Out-Null }
  $end = (Get-Date).AddSeconds(150)
  do { Start-Sleep -Seconds 5; docker info *> $null } while ($LASTEXITCODE -ne 0 -and (Get-Date) -lt $end)
}
if ($LASTEXITCODE -eq 0) { Ok "Docker running" } else { Warn "Docker is not running: charts and CSV files won't work" }

Say "`n=== Starting services (one tab each) ===" Cyan
Start-Tab '9router' $Repo "node '$Router' --no-browser --skip-update --host 127.0.0.1"
if (Wait-Url 'http://127.0.0.1:20128/v1/models' 60) { Ok "9router   http://127.0.0.1:20128/dashboard" } else { Warn "9router did not start: the engine will use Gemini directly" }
Start-Tab 'Email' $Engine "& '$Py' -m aiosmtpd -n -l localhost:1025"
# 0.0.0.0 = reachable from the phone over Wi-Fi (no USB needed). /v1 calls still need the app key.
Start-Tab 'Engine' $Engine "& '$Py' -m server --host 0.0.0.0 --port 8000"
Start-Tab 'Metro' $Repo "node '$Repo\node_modules\react-native\cli.js' start"

$h = Wait-Url 'http://127.0.0.1:8000/health' 90
if ($h) {
  if ($h -match '"available":\s*true') { Ok "Engine    http://127.0.0.1:8000/health (sandbox ready)" }
  else { Warn "Engine is up but the sandbox is not available (is Docker running?)" }
} else { Bad "Engine did not start: see the Engine tab" }
$end = (Get-Date).AddSeconds(20); while (-not (Test-Port 1025) -and (Get-Date) -lt $end) { Start-Sleep 1 }
if (Test-Port 1025) { Ok "Email     localhost:1025 (sent emails appear in the Email tab)" } else { Bad "Email server did not start: see the Email tab" }
if (Wait-Url 'http://127.0.0.1:8081/status' 90) { Ok "Metro     http://127.0.0.1:8081" } else { Bad "Metro did not start: see the Metro tab" }

# The address the phone uses over Wi-Fi (the app's default is in src/config/agent.local.ts;
# it can be changed in the app: Assistant tab -> long-press the status line).
$wifiIp = (Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
  Where-Object { $_.InterfaceAlias -match 'Wi-?Fi|WLAN' -and $_.IPAddress -notlike '169.254*' } | Select-Object -First 1).IPAddress
if ($wifiIp) {
  Ok "Phone over Wi-Fi: Assistant address http://${wifiIp}:8000 (phone on the same Wi-Fi/hotspot, no USB needed)"
  $local = Join-Path $Repo 'src\config\agent.local.ts'
  if ((Test-Path $local) -and -not (Select-String -Path $local -Pattern ([regex]::Escape("${wifiIp}:8000")) -Quiet)) {
    Warn "the app's default address differs: in the app, Assistant tab -> long-press the status line -> ${wifiIp}"
  }
} else { Warn "no Wi-Fi address found: connect the laptop to the same Wi-Fi/hotspot as the phone" }

Say "`n=== Phone over USB (only for development builds) ===" Cyan
$devices = (& adb devices 2>$null) | Select-String -Pattern '\tdevice$'
if (-not $devices) {
  Say "  no phone on USB: fine for the installed standalone app (it uses Wi-Fi). For development, plug in and press R."

} else {
  & adb reverse tcp:8000 tcp:8000 | Out-Null
  & adb reverse tcp:8081 tcp:8081 | Out-Null
  Ok "port forwards set (app -> engine 8000, app -> Metro 8081)"
  if ($Build) {
    Say "  building and installing the app (first time takes a few minutes)..."
    Push-Location $Repo; npm run android -- --no-packager; Pop-Location
  } else {
    & adb shell am start -n com.volt.store/com.volt.MainActivity *> $null
    Ok "app opened on the device (run with -Build if it isn't installed yet)"
  }
}

if (-not $InTerminal) { Say "`nAll started. To stop everything: stop-volt.cmd`n" Green; return }

# --- control loop: Q = stop everything, R = redo phone port forwards ---------------------------------
Say "`nAll set. Tabs: 9router | Email | Engine | Metro." Green
Say "Press Q to stop everything and close, R to reconnect the phone (after plugging it in again)." Green
while ($true) {
  if ((Get-Content $GenFile -ErrorAction SilentlyContinue) -ne $script:Gen) { exit 0 }   # started again elsewhere
  if ([Console]::KeyAvailable) {
    $k = [Console]::ReadKey($true).Key
    if ($k -eq 'Q') { Say "`nStopping..." Cyan; Stop-Volt; exit 0 }
    if ($k -eq 'R') {
      $devices = (& adb devices 2>$null) | Select-String -Pattern '\tdevice$'
      if ($devices) {
        & adb reverse tcp:8000 tcp:8000 | Out-Null; & adb reverse tcp:8081 tcp:8081 | Out-Null
        & adb shell am start -n com.volt.store/com.volt.MainActivity *> $null
        Ok "phone reconnected and app opened"
      } else { Warn "still no phone found (check the cable and USB debugging)" }
    }
  }
  Start-Sleep -Milliseconds 400
}
