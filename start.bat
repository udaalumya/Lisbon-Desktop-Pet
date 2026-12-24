@echo off
setlocal
set "ROOT=%~dp0"
if "%ROOT:~-1%"=="\" set "ROOT=%ROOT:~0,-1%"

if not exist "%ROOT%\.cache\temp" mkdir "%ROOT%\.cache\temp"
if not exist "%ROOT%\data\logs" mkdir "%ROOT%\data\logs"

set "TEMP=%ROOT%\.cache\temp"
set "TMP=%ROOT%\.cache\temp"
set "electron_config_cache=%ROOT%\.cache\electron"
set "ELECTRON_RUN_AS_NODE="

cd /d "%ROOT%"
call "%ROOT%\node_modules\.bin\electron.cmd" .
