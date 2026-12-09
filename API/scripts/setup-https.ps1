$ErrorActionPreference = 'Stop'

$domain = 'cameraias.com'
$serverIp = '172.16.27.19'
$appDataDirectory = Join-Path $env:APPDATA 'CameraViewer'
$pfxPath = Join-Path $appDataDirectory 'cameraias.pfx'
$publicCertPath = Join-Path (Split-Path -Parent $PSScriptRoot) 'client-setup\cameraias.cer'

$identity = [Security.Principal.WindowsIdentity]::GetCurrent()
$principal = New-Object Security.Principal.WindowsPrincipal($identity)
$isAdministrator = $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $isAdministrator) {
  $arguments = '-NoProfile -ExecutionPolicy Bypass -File "{0}"' -f $PSCommandPath
  $elevated = Start-Process powershell.exe -Verb RunAs -ArgumentList $arguments -Wait -PassThru
  exit $elevated.ExitCode
}

$lanAddress = Get-NetIPAddress -AddressFamily IPv4 -IPAddress $serverIp -ErrorAction SilentlyContinue
if (-not $lanAddress) {
  throw "Expected LAN address $serverIp is not assigned to this computer. Update SERVER_IP in this script and client-setup\add-hosts.bat first."
}

$certificate = Get-ChildItem Cert:\CurrentUser\My |
  Where-Object {
    $_.Subject -eq "CN=$domain" -and
    $_.HasPrivateKey -and
    $_.NotAfter -gt (Get-Date).AddDays(30)
  } |
  Sort-Object NotAfter -Descending |
  Select-Object -First 1

if (-not $certificate) {
  $certificate = New-SelfSignedCertificate `
    -DnsName $domain `
    -CertStoreLocation Cert:\CurrentUser\My `
    -KeyAlgorithm RSA `
    -KeyLength 2048 `
    -KeyExportPolicy Exportable `
    -NotAfter (Get-Date).AddYears(2)
}

New-Item -ItemType Directory -Force -Path $appDataDirectory | Out-Null
$emptyPassword = New-Object System.Security.SecureString
Export-PfxCertificate -Cert $certificate -FilePath $pfxPath -Password $emptyPassword -Force | Out-Null
Export-Certificate -Cert $certificate -FilePath $publicCertPath -Force | Out-Null
Import-Certificate -FilePath $publicCertPath -CertStoreLocation Cert:\CurrentUser\Root | Out-Null

$firewallRule = Get-NetFirewallRule -DisplayName 'Camera Viewer HTTPS (LAN)' -ErrorAction SilentlyContinue
if (-not $firewallRule) {
  New-NetFirewallRule `
    -DisplayName 'Camera Viewer HTTPS (LAN)' `
    -Direction Inbound `
    -Protocol TCP `
    -LocalPort 443 `
    -RemoteAddress LocalSubnet `
    -Action Allow | Out-Null
}

$hostsPath = Join-Path $env:SystemRoot 'System32\drivers\etc\hosts'
$hostsLines = @(
  Get-Content $hostsPath -ErrorAction SilentlyContinue |
    Where-Object { $_ -notmatch '^\s*[^#].*\s(www\.)?cameraias\.com(\s|$)' }
)
$hostsLines += "$serverIp`t$domain"
$hostsLines += "$serverIp`twww.$domain"
[System.IO.File]::WriteAllLines($hostsPath, $hostsLines, [System.Text.Encoding]::ASCII)
ipconfig /flushdns | Out-Null

Write-Host "HTTPS certificate created and trusted for the current Windows user."
Write-Host "PFX: $pfxPath"
Write-Host "Public certificate for clients: $publicCertPath"
Write-Host "Hosts: $domain -> $serverIp"
Write-Host 'Firewall allows TCP 443 from the local subnet.'
Write-Host 'Restart the Camera Viewer server to start the HTTPS listener.'
