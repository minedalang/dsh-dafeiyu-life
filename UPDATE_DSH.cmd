@echo off
setlocal
cd /d "%~dp0"
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0UPDATE_DSH.ps1" %*
set "DSH_EXIT=%ERRORLEVEL%"
echo.
if not "%DSH_EXIT%"=="0" (
  echo DSH update was not completed. Check the error above.
) else (
  echo DSH update checks finished. Review changes before committing.
)
echo.
pause
exit /b %DSH_EXIT%
