param(
    [Parameter(Mandatory)]
    [ValidateSet('Read', 'Import', 'SetDatabase')]
    [string] $Action
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Security

$localData = [Environment]::GetFolderPath('LocalApplicationData')
$directory = Join-Path $localData 'CameraViewer'
$vaultPath = Join-Path $directory 'secrets.dpapi'
$scope = [System.Security.Cryptography.DataProtectionScope]::CurrentUser
$utf8 = [System.Text.Encoding]::UTF8
$vaultExists = [IO.File]::Exists($vaultPath)

if ($Action -eq 'Read') {
    $secretBytes = [System.Security.Cryptography.ProtectedData]::Unprotect(
        [IO.File]::ReadAllBytes($vaultPath), $null, $scope)
    [Console]::OpenStandardOutput().Write($secretBytes, 0, $secretBytes.Length)
    exit
}

if ($Action -eq 'Import') {
    if ($vaultExists) { throw 'A CameraViewer vault already exists. Use SetDatabase to update it.' }
    $inputReader = [IO.StreamReader]::new([Console]::OpenStandardInput(), $utf8)
    $database = $inputReader.ReadToEnd() | ConvertFrom-Json
} else {
    $server = Read-Host 'SQL Server address'
    $port = Read-Host 'SQL Server port [1433]'
    $databaseName = Read-Host 'Database name'
    $user = Read-Host 'SQL Server user'
    $password = Read-Host 'SQL Server password' -AsSecureString
    $database = @{
        server = $server.Trim()
        port = if ($port) { [int] $port } else { 1433 }
        database = $databaseName.Trim()
        user = $user.Trim()
        password = [System.Net.NetworkCredential]::new('', $password).Password
    }
}

if (-not $database.server -or -not $database.database -or -not $database.user -or
    -not $database.password -or $database.port -lt 1 -or $database.port -gt 65535) {
    throw 'Enter a SQL Server address, port, database, user, and password.'
}

if ($vaultExists) {
    $previousBytes = [System.Security.Cryptography.ProtectedData]::Unprotect(
        [IO.File]::ReadAllBytes($vaultPath), $null, $scope)
    $sessionKey = ($utf8.GetString($previousBytes) | ConvertFrom-Json).sessionKey
} else {
    $legacyKeyPath = Join-Path (Split-Path -Parent $PSScriptRoot) '.session-secret'
    if ([IO.File]::Exists($legacyKeyPath)) {
        $keyBytes = [IO.File]::ReadAllBytes($legacyKeyPath)
    } else {
        $keyBytes = [byte[]]::new(32)
        $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
        try { $rng.GetBytes($keyBytes) } finally { $rng.Dispose() }
    }
    if ($keyBytes.Length -ne 32) { throw 'The CAMERA session key must contain 32 bytes.' }
    $sessionKey = [Convert]::ToBase64String($keyBytes)
}

$json = @{ database = $database; sessionKey = $sessionKey } | ConvertTo-Json -Compress
$protected = [System.Security.Cryptography.ProtectedData]::Protect($utf8.GetBytes($json), $null, $scope)
[IO.Directory]::CreateDirectory($directory) | Out-Null
$tempPath = Join-Path $directory ([Guid]::NewGuid().ToString('N') + '.tmp')
try {
    [IO.File]::WriteAllBytes($tempPath, $protected)
    if ($vaultExists) {
        [IO.File]::Replace($tempPath, $vaultPath, [NullString]::Value)
    } else {
        [IO.File]::Move($tempPath, $vaultPath)
    }
} finally {
    [IO.File]::Delete($tempPath)
}
Write-Output 'Saved CAMERA secrets with Windows DPAPI (CurrentUser).'
