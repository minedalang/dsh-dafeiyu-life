@echo off
setlocal
set "DSH_LOCAL_INSTALL_WITH_PROFILE="
if /I "%~1"=="-UseShellProfile" goto use_profile
powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0UPDATE_LOCAL_DSH.ps1" %*
goto finished
:use_profile
set "DSH_LOCAL_INSTALL_WITH_PROFILE=1"
powershell.exe -NoLogo -ExecutionPolicy Bypass -File "%~dp0UPDATE_LOCAL_DSH.ps1" %*
:finished
set "RC=%ERRORLEVEL%"
echo.
echo Exit code: %RC%
pause
exit /b %RC%
