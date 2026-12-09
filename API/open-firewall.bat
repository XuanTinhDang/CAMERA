@echo off
rem Mo cong 80 tren Windows Firewall, chi cho cac dai IP noi bo. Can quyen admin.
rem Xoa luon rule cu cong 8090 neu co.
net session >nul 2>&1
if %errorlevel% neq 0 (
  echo Can quyen Administrator - dang mo lai voi quyen admin...
  powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
  exit /b
)
powershell -NoProfile -Command "Remove-NetFirewallRule -DisplayName 'Camera Viewer 8090' -ErrorAction SilentlyContinue; Remove-NetFirewallRule -DisplayName 'Camera Viewer 80' -ErrorAction SilentlyContinue; New-NetFirewallRule -DisplayName 'Camera Viewer 80' -Direction Inbound -Protocol TCP -LocalPort 80 -Action Allow -Profile Any -RemoteAddress 10.0.0.0/8,172.16.0.0/12,192.168.0.0/16 | Out-Null; Get-NetFirewallRule -DisplayName 'Camera Viewer 80' | Select-Object DisplayName,Enabled,Action | Format-Table"
echo Da mo cong 80 cho mang noi bo (10.x, 172.16-31.x, 192.168.x).
pause
