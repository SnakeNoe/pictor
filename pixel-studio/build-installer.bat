@echo off
setlocal
cd /d "%~dp0"
title Pixel Studio - build installer
call "%~dp0_node.bat"
if errorlevel 1 goto fail

if exist "node_modules\electron-builder" goto build
echo.
echo Installing dependencies. The first time this takes a few minutes...
echo.
call "%NPM%" install
if errorlevel 1 goto fail

:build
echo.
echo Building the installer...
echo.
call "%NPM%" run dist
if errorlevel 1 goto failbuild
echo.
echo Done. The installer is in the "dist" folder.
start "" "%~dp0dist"
pause
goto end

:failbuild
echo.
echo If you see "Cannot create symbolic link" above, close this window,
echo right-click build-installer.bat and choose "Run as administrator".
:fail
echo.
echo Something went wrong. Copy the messages above and send them to Claude.
pause
exit /b 1

:end
endlocal
