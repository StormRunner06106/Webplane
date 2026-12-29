@echo off
setlocal DisableDelayedExpansion
if not exist "%~dp0index.html" (
    echo Skystrike needs index.html in the same folder as run.bat.
    pause
    exit /b 1
)
if /i "%~1"=="--offline" goto offline
set "SKYSTRIKE_ARGS=0 --play"
if /i "%~1"=="--local" goto launch

rem Pick a physical LAN adapter, preferring the route with the lowest metric.
rem A second launch should open the existing game without starting another server.
set "LAN_IP=127.0.0.1"
set "LAN_PORT=8766"
for /f "tokens=1,2" %%A in ('powershell.exe -NoProfile -NonInteractive -Command ^
    "$physical = (Get-NetAdapter -Physical | Where-Object Status -eq Up).ifIndex;" ^
    "$adapters = Get-NetIPConfiguration | Where-Object InterfaceIndex -In $physical | Sort-Object { !$_.IPv4DefaultGateway }, { $_.NetIPv4Interface.InterfaceMetric };" ^
    "$ip = $adapters.IPv4Address.IPAddress | Where-Object { $_ -match '^(10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.)' } | Select-Object -First 1;" ^
    "if (!$ip) { $ip = '127.0.0.1' };" ^
    "$listener = Get-NetTCPConnection -State Listen -LocalPort 8766 -ErrorAction SilentlyContinue | Where-Object { $_.LocalAddress -in $ip,'0.0.0.0','::' } | Select-Object -First 1;" ^
    "if (!$listener) { Write-Output ($ip + ' 8766') } elseif ((Get-Process -Id $listener.OwningProcess).ProcessName -eq 'skystrike-socket') { Write-Output ($ip + ' reuse') } else { Write-Output ($ip + ' 0') }"') do (
    set "LAN_IP=%%A"
    set "LAN_PORT=%%B"
)
if "%LAN_PORT%"=="reuse" (
    start "" "http://%LAN_IP%:8766/?mode=multi"
    exit /b
)
if "%LAN_IP%"=="127.0.0.1" echo No private LAN address found. Opening on this computer only.
set "SKYSTRIKE_ARGS=%LAN_PORT% --lan=%LAN_IP% --play"

:launch
if exist "%~dp0backend\skystrike-socket.exe" goto portable
if not exist "%~dp0backend\Cargo.toml" goto offline
if exist "%USERPROFILE%\.cargo\bin\cargo.exe" set "PATH=%USERPROFILE%\.cargo\bin;%PATH%"
where.exe cargo.exe >nul 2>&1
if errorlevel 1 goto offline

echo Starting Skystrike. Leave this window open while playing.
cargo.exe run --locked --release --manifest-path "%~dp0backend\Cargo.toml" -- %SKYSTRIKE_ARGS%
if errorlevel 1 goto failed
exit /b 0

:portable
echo Starting Skystrike. Leave this window open while playing.
"%~dp0backend\skystrike-socket.exe" %SKYSTRIKE_ARGS%
if errorlevel 1 goto failed
exit /b 0

:failed
echo The local service stopped. Open index.html to play offline.
pause
exit /b 1

:offline
if /i "%~1"=="--lan" (
    echo LAN play needs Cargo or a multiplayer build of backend\skystrike-socket.exe.
    exit /b 1
)
echo Starting Skystrike offline without flight tracking.
start "" "%~dp0index.html"
if errorlevel 1 (
    echo Could not open Skystrike. Try opening index.html in your browser.
    pause
    exit /b 1
)
