# Quan ly server chay nen (khong can quyen admin).
#   install   : tu chay khi dang nhap Windows + chay ngay
#   uninstall : bo tu chay + dung server
#   start / stop / status
param([ValidateSet('install', 'uninstall', 'start', 'stop', 'status')][string]$Action = 'status')
$ErrorActionPreference = 'Stop'

$root = Split-Path -Parent $PSScriptRoot  # thu muc API
$runner = Join-Path $PSScriptRoot 'run-server.bat'
$vbs = Join-Path ([Environment]::GetFolderPath('Startup')) 'CameraViewer.vbs'
$port = if ($env:PORT) { $env:PORT } else { 80 }

function Get-Loops {
  Get-CimInstance Win32_Process -Filter "Name='cmd.exe'" | Where-Object { $_.CommandLine -like "*$runner*" }
}
function Stop-Tree($procId) {
  Get-CimInstance Win32_Process -Filter "ParentProcessId=$procId" | ForEach-Object { Stop-Tree $_.ProcessId }
  Stop-Process -Id $procId -Force -ErrorAction SilentlyContinue
}
function Stop-Server {
  $loops = @(Get-Loops)
  foreach ($l in $loops) { Stop-Tree $l.ProcessId }
  if ($loops.Count) { 'Da dung server.' } else { 'Server khong chay.' }
}
function Start-Server {
  if (Get-Loops) { 'Server dang chay roi.'; return }
  $busy = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue
  if ($busy) { "Cong $port dang bi chuong trinh khac dung (PID $($busy[0].OwningProcess)). Hay tat no truoc."; return }
  Start-Process cmd.exe -ArgumentList '/c', "`"$runner`"" -WindowStyle Hidden
  "Da chay server an. Log: $root\logs\server.log"
}
function Show-Status {
  "Tu chay khi dang nhap : $(if (Test-Path $vbs) { 'CO' } else { 'KHONG' })"
  "Tien trinh nen       : $(if (Get-Loops) { 'DANG CHAY' } else { 'KHONG CHAY' })"
  $listen = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue
  "Cong $port            : $(if ($listen) { 'DANG MO' } else { 'CHUA MO' })"
  $suffix = if ("$port" -eq '80') { '' } else { ":$port" }
  $ips = Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.IPAddress -notmatch '^(127|169\.254)' } | ForEach-Object { $_.IPAddress }
  foreach ($ip in $ips) { "Dia chi truy cap      : http://${ip}$suffix" }
  "Ten mien             : http://cameraias.com$suffix  (may xem can chay client-setup\add-hosts.bat)"
}

switch ($Action) {
  'install' {
    Set-Content -Path $vbs -Encoding ASCII -Value "CreateObject(`"WScript.Shell`").Run `"`"`"$runner`"`"`", 0, False"
    "Da cai tu chay: $vbs"
    Start-Server
  }
  'uninstall' {
    if (Test-Path $vbs) { Remove-Item $vbs -Force; 'Da bo tu chay khi dang nhap.' }
    Stop-Server
  }
  'start' { Start-Server }
  'stop' { Stop-Server }
  'status' { Show-Status }
}
