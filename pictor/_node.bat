@echo off
rem Shared helper: finds Node.js or downloads a portable copy into tools\node.
rem Sets NPM to the npm command to use. Exit code 1 on failure.
set "NODE_DIR=%~dp0tools\node"
if exist "%NODE_DIR%\node.exe" goto use_portable
where node >nul 2>nul
if %errorlevel%==0 goto use_system

echo.
echo Node.js was not found. Downloading a portable copy (about 30 MB)...
echo It stays inside this folder (tools\node). Nothing is installed in Windows.
echo.
set "NV=v20.18.1"
set "ZIP=%TEMP%\node-%NV%-win-x64.zip"
curl -L --fail -o "%ZIP%" "https://nodejs.org/dist/%NV%/node-%NV%-win-x64.zip"
if errorlevel 1 (
  echo Could not download Node.js. Check your internet connection.
  exit /b 1
)
if not exist "%~dp0tools" mkdir "%~dp0tools"
tar -xf "%ZIP%" -C "%~dp0tools"
if errorlevel 1 (
  echo Could not unpack Node.js.
  exit /b 1
)
rename "%~dp0tools\node-%NV%-win-x64" node
del "%ZIP%" >nul 2>nul

:use_portable
set "PATH=%NODE_DIR%;%PATH%"
set "NPM=%NODE_DIR%\npm.cmd"
exit /b 0

:use_system
rem Use the full path of npm.cmd: calling it by name in quotes makes cmd
rem resolve its folder wrongly (it looks for npm inside this project).
for /f "delims=" %%i in ('where npm.cmd 2^>nul') do (
  set "NPM=%%i"
  exit /b 0
)
echo Node.js is installed but npm.cmd was not found.
exit /b 1
