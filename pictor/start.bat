@echo off
rem Re-open inside "cmd /k" so the window never closes on its own.
if not "%~1"=="__inner" (
  cmd /k ""%~f0" __inner"
  exit /b
)
setlocal
cd /d "%~dp0"
title Pictor - start
echo ==== Pictor ====
echo Folder: %cd%

call "%~dp0_node.bat"
if errorlevel 1 goto fail
echo Node.js: & node -v
echo npm: %NPM%

if exist "node_modules\electron\dist\electron.exe" goto run
echo.
echo Installing dependencies. The first time this takes a few minutes...
echo.
call "%NPM%" install
if errorlevel 1 goto fail

rem Safety net: if npm still skipped Electron's download step, run it here.
if not exist "node_modules\electron\dist\electron.exe" (
  echo.
  echo Downloading Electron, the engine of the app...
  call "%NPM%" install-scripts approve electron --no-allow-scripts-pin
  call "%NPM%" rebuild electron
)
if not exist "node_modules\electron\dist\electron.exe" (
  echo.
  echo Electron did not finish downloading. Delete the node_modules folder and package-lock.json, then run start.bat again.
  goto fail
)

:run
echo.
echo Starting Pictor... Keep this window open while you use the app.
echo.
call "node_modules\.bin\electron.cmd" . --enable-logging
echo.
echo The app was closed (exit code %errorlevel%).
echo If it closed by itself or never appeared, copy the messages above and send them to Claude.
goto end

:fail
echo.
echo Something went wrong. Copy the messages above and send them to Claude.

:end
endlocal
