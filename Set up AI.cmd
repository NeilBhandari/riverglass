@echo off
setlocal
cd /d "%~dp0"
title Riverglass - Connect AI
node scripts/setup-ai.mjs
pause

