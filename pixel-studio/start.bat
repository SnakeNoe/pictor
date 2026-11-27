@echo off
setlocal
cd /d "%~dp0"
title Pixel Studio - start
call "%~dp0_node.bat"
if errorlevel 1 goto fail

if exist "node_modules\electron\dist\electron.exe" goto run
echo.
echo Installing dependencies. The first time this takes a few minutes...
echo.
call "%NPM%" install
if errorlevel 1 goto fail

:run
echo.
echo Starting Pixel Studio... (close the app window to finish)
call "%NPM%" start
goto end

:fail
echo.
echo Something went wrong. Copy the messages above and send them to Claude.
pause
exit /b 1

:end
endlocal
