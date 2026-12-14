@echo off
setlocal EnableExtensions
title YouTube Music for Discord - Setup
cd /d "%~dp0"

echo ============================================
echo  YouTube Music for Discord - Setup
echo ============================================
echo.

set "NODE=node"
set "NPM=npm"

rem Find Node.js. A fresh install may not be on PATH in this window yet.
where node >nul 2>&1
if not errorlevel 1 goto have_node
if exist "%ProgramFiles%\nodejs\node.exe" (
  set "NODE=%ProgramFiles%\nodejs\node.exe"
  set "NPM=%ProgramFiles%\nodejs\npm.cmd"
  goto have_node
)
goto install_node

:have_node
"%NODE%" -e "if (+process.versions.node.split('.')[0] < 20) process.exit(1)"
if errorlevel 1 goto old_node
goto node_ok

:old_node
echo Node.js is too old on this PC. Version 20 or newer is needed.
echo.

:install_node
where winget >nul 2>&1
if errorlevel 1 goto no_winget
echo Setup will install Node.js LTS now.
echo A Windows permission window can appear. Click Yes.
echo.
winget install --id OpenJS.NodeJS.LTS -e --source winget --silent --accept-package-agreements --accept-source-agreements
set "NODE=%ProgramFiles%\nodejs\node.exe"
set "NPM=%ProgramFiles%\nodejs\npm.cmd"
if not exist "%NODE%" goto no_winget
echo.
echo Node.js is installed.
goto node_ok

:no_winget
echo.
echo Setup cannot install Node.js on this PC.
echo Open https://nodejs.org in a browser, install the LTS version,
echo then run setup.bat again.
pause
exit /b 1

:node_ok
"%NODE%" -v
echo.
echo Installing the app files. This can take a minute.
echo.
if "%NPM%"=="npm" (
  call npm install --no-fund --no-audit
) else (
  call "%NPM%" install --no-fund --no-audit
)
if errorlevel 1 goto npm_failed
echo.
echo App files are installed.
echo.

if not exist "config.json" goto no_config
if not exist "extension\manifest.json" goto no_extension

rem A second copy cannot use port 47833. Ask only when the port is free.
rem No output (PowerShell missing or port free) means free.
set "PS=%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe"
set "BUSY="
for /f %%R in ('"%PS%" -NoProfile -Command "try { if (Get-NetTCPConnection -LocalPort 47833 -State Listen -ErrorAction Stop) { Write-Output 1 } } catch { }" 2^>nul') do set "BUSY=%%R"

if "%BUSY%"=="1" (
  echo A copy of the app is already running on port 47833.
  echo Quit it from the tray icon, or close the old window, then start again.
  goto finish
)

echo.
set "ANSWER="
set /p "ANSWER=Start YouTube Music for Discord in the tray now? [Y/N]: "
if /i "%ANSWER%"=="Y" goto start_app
echo.
echo Setup is done. Double-click start.vbs when you want to run it.
goto finish

:start_app
echo.
echo Starting the app in the tray. There is no window.
start "" wscript.exe "%~dp0start.vbs"
echo Look for the icon near the clock.
goto finish

:npm_failed
echo.
echo The app files did not install.
echo Check the internet connection, then run setup.bat again.
pause
exit /b 1

:no_config
echo config.json is missing. Download the repo again, then run setup.bat.
pause
exit /b 1

:no_extension
echo The extension folder is missing. Download the repo again, then run setup.bat.
pause
exit /b 1

:finish
echo.
echo Last step, once:
echo   1. Open chrome://extensions in Chrome or Edge.
echo   2. Turn on Developer mode.
echo   3. Click Load unpacked and pick the "extension" folder here.
echo.
echo Play a song on https://music.youtube.com, then open Discord.
echo If Chrome asks for local network access, click Allow.
echo.
pause
exit /b 0
