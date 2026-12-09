// Danh sách camera từ bảng dbo.SWSCamera (đọc + thêm/sửa/xoá cho trang cài đặt)
const config = require('../config');
const { sql, getPool } = require('../db');

const CACHE_MS = 30000;
let cache = { at: 0, list: [] };
const reloadListeners = [];

// Được gọi mỗi khi đọc lại database (dùng để cập nhật các luồng đang chạy)
function onCamerasReloaded(fn) {
  reloadListeners.push(fn);
}

async function loadCameras(force = false) {
  if (!force && Date.now() - cache.at < CACHE_MS) return cache.list;
  const pool = await getPool();
  const result = await pool.request().query(`
    SELECT IdRow, Id, CAMLocation, IpAddress, Port, Username, Password,
           CAMType, ViewType, Status, Description
    FROM dbo.SWSCamera
    ORDER BY ViewType, Id`);
  cache = { at: Date.now(), list: result.recordset };
  for (const fn of reloadListeners) fn(cache.list);
  return cache.list;
}

async function findCamera(id) {
  const match = (c) => String(c.IdRow) === String(id);
  return (await loadCameras()).find(match) || (await loadCameras(true)).find(match);
}

// Dữ liệu trả về trình duyệt — không bao gồm tài khoản/mật khẩu camera
function toPublic(c) {
  return {
    id: c.IdRow,
    code: c.Id,
    name: c.CAMLocation || `Camera ${c.Id}`,
    description: c.Description || '',
    ip: c.IpAddress,
    camType: c.CAMType,
    camTypeName: config.labels.camType[c.CAMType] || `Loại ${c.CAMType}`,
    viewType: c.ViewType,
    viewTypeName: config.labels.viewType[c.ViewType] || `Nhóm ${c.ViewType}`,
    active: c.Status === 1,
  };
}

// ---------------------------------------------------------------------------
// Trang cài đặt
// ---------------------------------------------------------------------------
const SETUP_COLUMNS = `IdRow, Id, CAMLocation, IpAddress, Port, Username,
  CASE WHEN ISNULL(Password, '') = '' THEN 0 ELSE 1 END AS HasPassword,
  CAMType, ViewType, Status, Description, AddWho, AddDate, EditWho, EditDate`;

// Dữ liệu cho trang cài đặt — có tài khoản, KHÔNG có mật khẩu
function toSetup(c) {
  return {
    ...toPublic(c),
    port: c.Port,
    username: c.Username || '',
    hasPassword: c.HasPassword === 1,
    addWho: c.AddWho,
    addDate: c.AddDate,
    editWho: c.EditWho,
    editDate: c.EditDate,
  };
}

async function listForSetup() {
  const pool = await getPool();
  const result = await pool.request().query(`SELECT ${SETUP_COLUMNS} FROM dbo.SWSCamera ORDER BY Id`);
  return result.recordset.map(toSetup);
}

async function getForSetup(idRow) {
  const pool = await getPool();
  const result = await pool
    .request()
    .input('idRow', sql.BigInt, idRow)
    .query(`SELECT ${SETUP_COLUMNS} FROM dbo.SWSCamera WHERE IdRow = @idRow`);
  return result.recordset[0] ? toSetup(result.recordset[0]) : null;
}

// Bản ghi đầy đủ (kể cả mật khẩu) — chỉ dùng trong server, ví dụ kiểm tra kết nối
async function getRaw(idRow) {
  const pool = await getPool();
  const result = await pool
    .request()
    .input('idRow', sql.BigInt, idRow)
    .query('SELECT * FROM dbo.SWSCamera WHERE IdRow = @idRow');
  return result.recordset[0] || null;
}

// Camera khác đang dùng IP này (trả về tên) hoặc null
async function findIpOwner(ip, exceptIdRow) {
  const pool = await getPool();
  const result = await pool
    .request()
    .input('ip', sql.NVarChar(50), ip)
    .input('except', sql.BigInt, exceptIdRow || 0)
    .query('SELECT TOP 1 CAMLocation FROM dbo.SWSCamera WHERE IpAddress = @ip AND IdRow <> @except');
  return result.recordset[0] ? result.recordset[0].CAMLocation : null;
}

function bindCamera(request, v) {
  return request
    .input('name', sql.NVarChar(50), v.CAMLocation)
    .input('ip', sql.NVarChar(50), v.IpAddress)
    .input('port', sql.Int, v.Port)
    .input('username', sql.NVarChar(50), v.Username || null)
    .input('password', sql.NVarChar(50), v.Password)
    .input('camType', sql.Int, v.CAMType)
    .input('viewType', sql.Int, v.ViewType)
    .input('status', sql.Int, v.Status)
    .input('description', sql.NVarChar(250), v.Description || null);
}

// Id (khoá chính) = Id lớn nhất + 1; khoá bảng trong giao dịch để 2 người thêm cùng lúc không trùng Id
async function createCamera(v, user) {
  const pool = await getPool();
  const tx = new sql.Transaction(pool);
  await tx.begin();
  try {
    const result = await bindCamera(tx.request(), v)
      .input('who', sql.NVarChar(50), user)
      .query(`
        DECLARE @id INT = (SELECT ISNULL(MAX(Id), 0) + 1 FROM dbo.SWSCamera WITH (UPDLOCK, HOLDLOCK));
        INSERT INTO dbo.SWSCamera
          (Id, CAMLocation, IpAddress, Port, Username, Password, CAMType, ViewType, Status, Description,
           AddWho, AddDate, EditWho, EditDate)
        VALUES
          (@id, @name, @ip, @port, @username, @password, @camType, @viewType, @status, @description,
           @who, GETDATE(), @who, GETDATE());
        SELECT CAST(SCOPE_IDENTITY() AS BIGINT) AS IdRow;`);
    await tx.commit();
    await loadCameras(true);
    return getForSetup(result.recordset[0].IdRow);
  } catch (err) {
    await tx.rollback().catch(() => {});
    throw err;
  }
}

// Không đổi Id (khoá chính phần mềm cân đang dùng). Mật khẩu rỗng = giữ nguyên.
async function updateCamera(idRow, v, user) {
  const pool = await getPool();
  const result = await bindCamera(pool.request(), v)
    .input('idRow', sql.BigInt, idRow)
    .input('who', sql.NVarChar(50), user)
    .query(`
      UPDATE dbo.SWSCamera SET
        CAMLocation = @name, IpAddress = @ip, Port = @port, Username = @username,
        Password = CASE WHEN @password = '' THEN Password ELSE @password END,
        CAMType = @camType, ViewType = @viewType, Status = @status, Description = @description,
        EditWho = @who, EditDate = GETDATE()
      WHERE IdRow = @idRow`);
  if (result.rowsAffected[0] === 0) return null;
  await loadCameras(true);
  return getForSetup(idRow);
}

async function deleteCamera(idRow) {
  const pool = await getPool();
  const result = await pool
    .request()
    .input('idRow', sql.BigInt, idRow)
    .query('DELETE FROM dbo.SWSCamera WHERE IdRow = @idRow');
  if (result.rowsAffected[0] === 0) return false;
  await loadCameras(true);
  return true;
}

module.exports = {
  loadCameras,
  findCamera,
  toPublic,
  onCamerasReloaded,
  listForSetup,
  getForSetup,
  getRaw,
  findIpOwner,
  createCamera,
  updateCamera,
  deleteCamera,
};
