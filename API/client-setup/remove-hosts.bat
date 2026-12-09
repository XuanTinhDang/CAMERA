@echo off
rem Xoa cameraias.com khoi file hosts cua may nay (can quyen admin, tu xin quyen).
set "DOMAIN=cameraias.com"
net session >nul 2>&1
if %errorlevel% neq 0 (
  powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
  exit /b
)
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$hosts = Join-Path $env:SystemRoot 'System32\drivers\etc\hosts';" ^
  "$lines = @(Get-Content $hosts | Where-Object { $_ -notmatch '\s(www\.)?%DOMAIN%(\s|$)' });" ^
  "Set-Content -Path $hosts -Value $lines -Encoding ASCII; ipconfig /flushdns | Out-Null"
echo Da xoa %DOMAIN% khoi file hosts.
pause
