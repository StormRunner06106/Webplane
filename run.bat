@echo off
setlocal DisableDelayedExpansion
if not exist "%~dp0index.html" (
    echo Skystrike needs index.html in the same folder as run.bat.
    pause
    exit /b 1
)
if /i "%~1"=="--offline" goto offline
set "SKYSTRIKE_ARGS=0 --play"
if /i "%~1"=="--lan" set "SKYSTRIKE_ARGS=8766 --lan --play"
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
