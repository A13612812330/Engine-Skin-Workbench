@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>&1 || (echo Node.js 22+ required & pause & exit /b 1)
node scripts\install.cjs
if errorlevel 1 pause
