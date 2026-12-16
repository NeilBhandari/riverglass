@echo off
setlocal
cd /d "%~dp0"
title Riverglass - Chicago trip planner
if not exist "node_modules\wrangler\bin\wrangler.js" (
  echo Installing the locked dependencies for the local Worker...
  call npm ci --no-fund --no-audit
  if errorlevel 1 goto failed
)
echo Choose Plan my trip at http://127.0.0.1:8787/ when ready. Leave this window open.
call npm run sandbox
if not errorlevel 1 exit /b
:failed
echo Please check that Node.js 24 and npm are installed, and port 8787 is free.
pause

