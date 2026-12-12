@echo off
rem Opens ONE Windows Terminal window with tabs: Volt (status, Q = stop) / 9router / Email / Engine / Metro.
rem Add -Build to also build and install the app on the phone.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\start-volt.ps1" %*
