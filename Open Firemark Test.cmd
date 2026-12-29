@echo off
cd /d "%~dp0"
title Firemark Test
call npm run design -- --open
if errorlevel 1 pause
