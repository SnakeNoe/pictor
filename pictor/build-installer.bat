@echo off
rem Re-open inside "cmd /k" so the window never closes on its own.
if not "%~1"=="__inner" (
  cmd /k ""%~f0" __inner"
  exit /b
)
setlocal
cd /d "%~dp0"
title Pictor - build installer
echo ==== Pictor installer ====
echo Folder: %cd%

call "%~dp0_node.bat"
if errorlevel 1 goto fail
echo Node.js: & node -v
echo npm: %NPM%

if exist "node_modules\electron-builder" goto build
echo.
echo Installing dependencies. The first time this takes a few minutes...
echo.
call "%NPM%" install
if errorlevel 1 goto fail

:build
rem Safety net: if npm still skipped Electron's download step, run it here.
if not exist "node_modules\electron\dist\electron.exe" (
  call "%NPM%" install-scripts approve electron --no-allow-scripts-pin
  call "%NPM%" rebuild electron
)
echo.
echo Building the installer...
echo.
rem Start clean so an old installer (and its old icon) never stays behind.
if exist "%~dp0dist" rmdir /s /q "%~dp0dist"
call "%NPM%" run dist
if errorlevel 1 goto failbuild
echo.
echo Done. The installer is in the "dist" folder.
echo If Windows still shows the old icon, run: ie4uinit.exe -show
start "" "%~dp0dist"
goto end

:failbuild
echo.
echo If you see "Cannot create symbolic link" above, close this window,
echo right-click build-installer.bat and choose "Run as administrator".
:fail
echo.
echo Something went wrong. Copy the messages above and send them to Claude.

:end
endlocal
