@echo off
rem Purpose: Launches the local OpenNeurotrace viewer on Windows.
rem File Dependencies: config/launch-windows.mjs.


setlocal
where node.exe >nul 2>&1
if errorlevel 1 (
  echo Install Node.js 22.13 or newer from nodejs.org, then reopen this launcher.
  pause
  exit /b 1
)
where npm.cmd >nul 2>&1
if errorlevel 1 (
  echo npm is required. Reinstall Node.js with npm, then reopen this launcher.
  pause
  exit /b 1
)

node "%~dp0config\launch-windows.mjs"
set "LAUNCH_STATUS=%ERRORLEVEL%"
if not "%LAUNCH_STATUS%"=="0" pause
exit /b %LAUNCH_STATUS%
