@echo off
rem Runs the app in a window, for troubleshooting.
rem For normal use, double-click start.vbs (tray icon, no window).
cd /d "%~dp0"
title YouTube Music for Discord
node src/index.mjs
if errorlevel 1 pause
