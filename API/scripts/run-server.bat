@echo off
rem Chay server va tu khoi dong lai neu bi dung. Dung boi scripts\service.ps1 (chay an).
cd /d "%~dp0.."
if not exist logs mkdir logs
:loop
for %%F in (logs\server.log) do if %%~zF GTR 10485760 move /y logs\server.log logs\server.old.log >nul
echo [%date% %time%] Khoi dong server >> logs\server.log
node server.js >> logs\server.log 2>&1
echo [%date% %time%] Server dung (ma %errorlevel%), khoi dong lai sau 5 giay >> logs\server.log
timeout /t 5 /nobreak >nul
goto loop
