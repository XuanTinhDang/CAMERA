# Chan doan ket noi toi may chu camera. Chay tren MAY XEM (khong can quyen admin).
# Ket qua duoc luu ra Desktop: kiem-tra-camera.txt
param(
  [string]$ServerIp = '172.16.27.19',
  [string]$Domain = 'cameraias.com',
  [int]$Port = 80
)

$report = New-Object System.Collections.Generic.List[string]
function Out-Line([string]$s) { $report.Add($s); Write-Host $s }
function Test-Tcp([string]$hostName, [int]$p) {
  $c = New-Object Net.Sockets.TcpClient
  try { return $c.ConnectAsync($hostName, $p).Wait(3000) -and $c.Connected } catch { return $false } finally { $c.Close() }
}
function Get-Http([string]$url) {
  try {
    $r = Invoke-WebRequest -Uri $url -UseBasicParsing -TimeoutSec 5 -MaximumRedirection 0 -ErrorAction Stop
    return "HTTP $($r.StatusCode)"
  } catch {
    if ($_.Exception.Response) { return "HTTP $([int]$_.Exception.Response.StatusCode)" }
    return "LOI: $($_.Exception.Message)"
  }
}

Out-Line "=== KIEM TRA KET NOI CAMERA  $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') ==="
Out-Line "May: $env:COMPUTERNAME   Nguoi dung: $env:USERNAME"
Out-Line ''

Out-Line '--- 1. IP cua may nay'
Get-NetIPConfiguration | Where-Object { $_.IPv4Address -and $_.NetAdapter.Status -eq 'Up' } | ForEach-Object {
  Out-Line ("  {0}: {1}/{2}  gateway {3}" -f $_.InterfaceAlias, $_.IPv4Address.IPAddress, $_.IPv4Address.PrefixLength, $_.IPv4DefaultGateway.NextHop)
}

Out-Line ''
Out-Line "--- 2. File hosts co dong $Domain ?"
$hostsLines = Get-Content (Join-Path $env:SystemRoot 'System32\drivers\etc\hosts') -ErrorAction SilentlyContinue |
  Where-Object { $_ -match [regex]::Escape($Domain) -and $_ -notmatch '^\s*#' }
if ($hostsLines) { $hostsLines | ForEach-Object { Out-Line "  $_" } } else { Out-Line '  KHONG CO -> chua chay add-hosts.bat (bang quyen admin)' }

Out-Line ''
Out-Line "--- 3. Ten $Domain phan giai ra IP nao?"
try {
  $resolved = [Net.Dns]::GetHostAddresses($Domain) | Where-Object { $_.AddressFamily -eq 'InterNetwork' } | ForEach-Object { $_.IPAddressToString }
  Out-Line "  $($resolved -join ', ')"
} catch { $resolved = @(); Out-Line "  KHONG PHAN GIAI DUOC" }

Out-Line ''
Out-Line "--- 4. Ping $ServerIp"
$ping = Test-Connection -ComputerName $ServerIp -Count 2 -Quiet -ErrorAction SilentlyContinue
Out-Line "  $(if ($ping) { 'OK' } else { 'KHONG PING DUOC (co the bi chan ICMP, xem tiep muc 5)' })"

Out-Line ''
Out-Line "--- 5. Ket noi TCP $ServerIp`:$Port"
$tcp = Test-Tcp $ServerIp $Port
Out-Line "  $(if ($tcp) { 'OK' } else { 'KHONG KET NOI DUOC' })"

Out-Line ''
Out-Line '--- 6. Tai trang'
$byIp = Get-Http "http://$ServerIp/login.html"
$byName = Get-Http "http://$Domain/login.html"
Out-Line "  http://$ServerIp/login.html   -> $byIp"
Out-Line "  http://$Domain/login.html  -> $byName"

Out-Line ''
Out-Line '--- 7. Proxy'
$ie = Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Internet Settings' -ErrorAction SilentlyContinue
Out-Line ("  ProxyEnable={0}  ProxyServer={1}  AutoConfigURL={2}  ProxyOverride={3}" -f $ie.ProxyEnable, $ie.ProxyServer, $ie.AutoConfigURL, $ie.ProxyOverride)

Out-Line ''
Out-Line '=== KET LUAN ==='
if (-not $tcp) {
  Out-Line "  May nay KHONG toi duoc $ServerIp cong $Port qua mang."
  Out-Line '  -> Mang dang chan giua 2 may (Wi-Fi client isolation, VLAN/ACL, hoac 2 may khac mang).'
  Out-Line '  -> Gui file nay cho IT: can mo truy cap TCP cong 80 toi may chu camera.'
} elseif ($byIp -notmatch 'HTTP (200|30\d)') {
  Out-Line "  Toi duoc cong $Port nhung trang khong tra ve dung ($byIp)."
} elseif ($resolved -notcontains $ServerIp) {
  Out-Line "  Vao bang IP duoc, nhung ten $Domain chua tro ve $ServerIp."
  Out-Line '  -> Chay add-hosts.bat (chuot phai > Run as administrator), roi thu lai.'
} elseif ($byName -notmatch 'HTTP (200|30\d)') {
  Out-Line "  Ten mien dung nhung tai trang loi ($byName) -> kiem tra proxy o muc 7."
} else {
  Out-Line "  MOI THU DEU OK. Mo trinh duyet va go day du: http://$Domain"
  Out-Line '  (Neu trinh duyet van loi: go dung "http://" o dau, khong phai https.)'
}

$file = Join-Path ([Environment]::GetFolderPath('Desktop')) 'kiem-tra-camera.txt'
$report | Set-Content -Path $file -Encoding UTF8
Write-Host ''
Write-Host "Da luu ket qua: $file"
