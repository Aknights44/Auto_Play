@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>&1 || (echo Please install Node.js 24 first. & pause & exit /b 1)
node backend/server.js
pause
