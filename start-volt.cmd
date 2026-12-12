@echo off
rem Starts 9router, fake email, AI engine, Metro and the phone port forwards. Add -Build to also install the app.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\start-volt.ps1" %*
pause
