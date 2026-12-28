@echo off
setlocal DisableDelayedExpansion
if not exist "%~dp0index.html" (
    echo Skystrike could not find index.html. Keep it in the same folder as run.bat.
    pause
    exit /b 1
)

start "" "%~dp0index.html"
if errorlevel 1 (
    echo Could not open Skystrike. Try opening index.html in your browser.
    pause
    exit /b 1
)
