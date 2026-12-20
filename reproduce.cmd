@echo off
setlocal EnableExtensions DisableDelayedExpansion
chcp 65001 >nul
pushd "%~dp0" || exit /b 1
set "PYTHONUTF8=1"
set "NODE_DIR=src\.runtime\node-v24.14.0-win-x64"
set "NODE_ZIP=src\.runtime\node-v24.14.0-win-x64.zip"
set "NODE_BIN=%NODE_DIR%\node.exe"
if exist "%NODE_BIN%" goto run
node.exe -e "process.exit(Number(process.versions.node.split('.')[0])>=18 && process.arch==='x64'?0:1)" >nul 2>&1
if not "%errorlevel%"=="0" goto portable
set "NODE_BIN=node.exe"
goto run

:portable
echo Preparing portable Node.js 24.14.0 for this project...
if not exist "src\.runtime" mkdir "src\.runtime"
if exist "%NODE_ZIP%" goto verify
curl.exe -fL --retry 3 --connect-timeout 20 --speed-time 90 --speed-limit 256 --output "%NODE_ZIP%.part" "https://nodejs.org/dist/v24.14.0/node-v24.14.0-win-x64.zip"
if not "%errorlevel%"=="0" goto fail
ren "%NODE_ZIP%.part" "node-v24.14.0-win-x64.zip" || goto fail
:verify
powershell.exe -NoProfile -NonInteractive -Command "$ErrorActionPreference='Stop'; $bytes=[IO.File]::ReadAllBytes([IO.Path]::GetFullPath($env:NODE_ZIP)); $hash=[BitConverter]::ToString([Security.Cryptography.SHA256]::Create().ComputeHash($bytes)).Replace('-',''); if ($hash -ne '313fa40c0d7b18575821de8cb17483031fe07d95de5994f6f435f3b345f85c66') { throw 'Node.js archive checksum mismatch. Remove the ZIP in src\.runtime and retry.' }"
if not "%errorlevel%"=="0" goto fail
tar.exe -xf "%NODE_ZIP%" -C "src\.runtime" "node-v24.14.0-win-x64/node.exe" "node-v24.14.0-win-x64/LICENSE"
if not "%errorlevel%"=="0" goto fail

:run
"%NODE_BIN%" "src\scripts\reproduce.mjs" %*
if not "%errorlevel%"=="0" goto fail
set "RESULT=0"
goto done

:fail
echo.
echo Build failed. See the message above and the troubleshooting notes in README.md.
set "RESULT=1"
:done
popd
if "%~1"=="" if not defined JBR_NO_PAUSE pause
exit /b %RESULT%
