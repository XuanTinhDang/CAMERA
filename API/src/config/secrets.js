const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

let storedSecrets;

function readSecrets() {
  if (storedSecrets) return storedSecrets;
  const localData = process.env.LOCALAPPDATA;
  if (process.platform !== 'win32' || !localData) return {};
  const vault = path.join(localData, 'CameraViewer', 'secrets.dpapi');
  if (!fs.existsSync(vault)) return {};

  const powershell = path.join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const script = path.resolve(__dirname, '../../scripts/secrets.ps1');
  try {
    const contents = execFileSync(powershell, [
      '-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
      '-File', script, '-Action', 'Read',
    ], { encoding: 'utf8', windowsHide: true, timeout: 10000, stdio: ['ignore', 'pipe', 'pipe'] });
    storedSecrets = JSON.parse(contents);
    return storedSecrets;
  } catch {
    throw new Error('Không đọc được kho bí mật CAMERA. Hãy chạy ứng dụng bằng tài khoản Windows đã tạo kho.');
  }
}

function getDatabaseConfig() {
  const { DB_SERVER, DB_PORT, DB_NAME, DB_USER, DB_PASSWORD } = process.env;
  const stored = DB_SERVER && DB_NAME && DB_USER && DB_PASSWORD ? {} : (readSecrets().database || {});
  const server = DB_SERVER || stored.server;
  const database = DB_NAME || stored.database;
  const user = DB_USER || stored.user;
  const password = DB_PASSWORD || stored.password;
  if (!server || !database || !user || !password) {
    throw new Error('Thiếu cấu hình SQL Server. Hãy chạy scripts\\secrets.ps1 -Action SetDatabase.');
  }

  return {
    server,
    port: Number(DB_PORT) || stored.port || 1433,
    database,
    user,
    password,
    options: { encrypt: false, trustServerCertificate: true, useUTC: false },
    pool: { max: 5, min: 0, idleTimeoutMillis: 30000 },
  };
}

module.exports = { getDatabaseConfig, readSecrets };
