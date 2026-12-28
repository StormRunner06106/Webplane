@echo off
setlocal DisableDelayedExpansion
if not exist "%~dp0index.html" (
    echo Skystrike needs index.html in the same folder as run.bat.
    pause
    exit /b 1
)
if /i "%~1"=="--offline" goto offline
if exist "%~dp0backend\skystrike-socket.exe" goto portable
if not exist "%~dp0backend\Cargo.toml" goto offline
if exist "%USERPROFILE%\.cargo\bin\cargo.exe" set "PATH=%USERPROFILE%\.cargo\bin;%PATH%"
where.exe cargo.exe >nul 2>&1
if errorlevel 1 goto offline

echo Starting Skystrike. Leave this window open for local flight tracking.
cargo.exe run --locked --release --manifest-path "%~dp0backend\Cargo.toml" -- 0 --play
if errorlevel 1 goto failed
exit /b 0

:portable
echo Starting Skystrike. Leave this window open for local flight tracking.
"%~dp0backend\skystrike-socket.exe" 0 --play
if errorlevel 1 goto failed
exit /b 0

:failed
echo The local service stopped. Open index.html to play offline.
pause
exit /b 1

:offline
echo Starting Skystrike offline without flight tracking.
start "" "%~dp0index.html"
if errorlevel 1 (
    echo Could not open Skystrike. Try opening index.html in your browser.
    pause
    exit /b 1
)
