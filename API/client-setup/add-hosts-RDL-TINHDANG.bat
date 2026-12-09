@echo off
rem ============================================================
rem  Chay tren MAY XEM CAMERA (can quyen admin, tu xin quyen).
rem  Them dong "<IP may chu> cameraias.com" vao file hosts de go
rem  https://cameraias.com la vao trang xem camera.
rem  Neu IP may chu thay doi: sua SERVER_IP ben duoi roi chay lai.
rem ============================================================
set "SERVER_IP=172.16.27.19"
set "DOMAIN=cameraias.com"

net session >nul 2>&1
if %errorlevel% neq 0 (
  echo Can quyen Administrator - dang mo lai voi quyen admin...
  powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
  exit /b
)

powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$cert = Join-Path '%~dp0' 'cameraias.cer';" ^
  "if (-not (Test-Path $cert)) { Write-Error 'Khong tim thay client-setup\cameraias.cer. Hay sao chep file chung chi tu may chu.'; exit 1 };" ^
  "certutil -addstore -f Root $cert | Out-Null; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE };" ^
  "$hosts = Join-Path $env:SystemRoot 'System32\drivers\etc\hosts';" ^
  "$lines = @(Get-Content $hosts -ErrorAction SilentlyContinue | Where-Object { $_ -notmatch '\s(www\.)?%DOMAIN%(\s|$)' });" ^
  "$lines += '%SERVER_IP%    %DOMAIN%';" ^
  "$lines += '%SERVER_IP%    www.%DOMAIN%';" ^
  "Set-Content -Path $hosts -Value $lines -Encoding ASCII;" ^
  "ipconfig /flushdns | Out-Null;" ^
  "Write-Host 'Da cap nhat file hosts:'; Get-Content $hosts | Select-String '%DOMAIN%'"

echo.
echo Xong. Mo trinh duyet va go:  https://%DOMAIN%
pause
