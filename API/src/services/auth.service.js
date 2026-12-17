// Đăng nhập bằng tài khoản trong dbo.SystemUsers (cột Pass = MD5 hex của mật khẩu).
// Chỉ tài khoản có IsUsed = 1 được đăng nhập. Phiên đăng nhập là cookie ký HMAC;
// phiên tự hết hiệu lực khi tài khoản bị tắt hoặc đổi mật khẩu.
const crypto = require("crypto");
const fs = require("fs");
const config = require("../config");
const { readSecrets } = require("../config/secrets");
const { sql, getPool } = require("../db");

const SECRET_FILE = config.paths.sessionSecret;
const COOKIE = "cam_session";
const SESSION_MS = config.auth.sessionMs;
const USER_CACHE_MS = config.auth.userCacheMs;

let secret;
function getSecret() {
  if (secret) return secret;
  if (process.platform === "win32") {
    const key = Buffer.from(readSecrets().sessionKey || "", "base64");
    if (key.length !== 32) {
      throw new Error("Thiếu khóa phiên CAMERA trong kho bí mật Windows.");
    }
    secret = key;
    return secret;
  }

  try {
    secret = fs.readFileSync(SECRET_FILE);
  } catch (err) {
    if (err.code !== "ENOENT") throw err;
    secret = crypto.randomBytes(32);
    fs.writeFileSync(SECRET_FILE, secret);
  }
  return secret;
}

function sign(data) {
  return crypto
    .createHmac("sha256", getSecret())
    .update(data)
    .digest("base64url");
}

function safeEqual(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

// ---------------------------------------------------------------------------
// Tài khoản
// ---------------------------------------------------------------------------
const userCache = new Map();

async function findUser(username, fresh = false) {
  const key = username.toLowerCase();
  const cached = userCache.get(key);
  if (!fresh && cached && Date.now() - cached.at < USER_CACHE_MS)
    return cached.user;
  const pool = await getPool();
  const result = await pool
    .request()
    .input("u", sql.NVarChar(250), username)
    .query(
      "SELECT TOP 1 UserName, Pass, GroupUser, IsUsed FROM dbo.SystemUsers WHERE UserName = @u",
    );
  const row = result.recordset[0];
  const user = row && row.IsUsed === 1 ? row : null;
  userCache.set(key, { at: Date.now(), user });
  return user;
}

// MD5 hex của mật khẩu (UTF-8, hoặc UTF-16 như Encoding.Unicode của .NET)
function passwordMatches(password, stored) {
  const hash = String(stored || "")
    .trim()
    .toLowerCase();
  return ["utf8", "utf16le"].some((enc) =>
    safeEqual(
      crypto.createHash("md5").update(String(password), enc).digest("hex"),
      hash,
    ),
  );
}

// Dấu vân tay của mật khẩu hiện tại — đổi mật khẩu thì phiên cũ hết hiệu lực
function passTag(user) {
  return sign("pass:" + user.Pass).slice(0, 12);
}

// ---------------------------------------------------------------------------
// Phiên đăng nhập
// ---------------------------------------------------------------------------
function createToken(user) {
  const data = `${Buffer.from(user.UserName).toString("base64url")}.${Date.now() + SESSION_MS}.${passTag(user)}`;
  return `${data}.${sign(data)}`;
}

// Trả về { username, group, exp } nếu phiên hợp lệ
async function verifyToken(token) {
  const parts = String(token || "").split(".");
  if (parts.length !== 4) return null;
  const [name, expStr, tag, sig] = parts;
  if (!safeEqual(sign(`${name}.${expStr}.${tag}`), sig)) return null;
  const exp = Number(expStr);
  if (!(exp > Date.now())) return null;
  const user = await findUser(Buffer.from(name, "base64url").toString());
  if (!user || !safeEqual(passTag(user), tag)) return null;
  return { username: user.UserName, group: user.GroupUser, exp };
}

function parseCookies(header) {
  const out = {};
  for (const part of String(header || "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0)
      out[part.slice(0, i).trim()] = decodeURIComponent(
        part.slice(i + 1).trim(),
      );
  }
  return out;
}

// Lấy token từ header "Authorization: Bearer <token>" (Swagger, Postman...) hoặc cookie (trang web)
function tokenFromRequest(req) {
  const m = /^Bearer\s+(\S+)$/i.exec(req.headers.authorization || "");
  return m ? m[1] : parseCookies(req.headers.cookie)[COOKIE];
}

async function getSession(req) {
  try {
    return await verifyToken(tokenFromRequest(req));
  } catch (err) {
    console.error("Lỗi kiểm tra phiên đăng nhập:", err.message);
    return null;
  }
}

function sessionCookie(token) {
  return `${COOKIE}=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${SESSION_MS / 1000}`;
}

function clearCookie() {
  return `${COOKIE}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0`;
}

// ---------------------------------------------------------------------------
// Khoá tạm theo IP sau nhiều lần đăng nhập sai
// ---------------------------------------------------------------------------
const failures = new Map();
const MAX_FAILS = config.auth.maxFails;
const LOCK_MS = config.auth.lockMs;

function isLocked(ip) {
  const f = failures.get(ip);
  return f && f.count >= MAX_FAILS && Date.now() - f.at < LOCK_MS;
}

function recordFailure(ip) {
  const f = failures.get(ip);
  if (!f || Date.now() - f.at > LOCK_MS)
    failures.set(ip, { count: 1, at: Date.now() });
  else failures.set(ip, { count: f.count + 1, at: Date.now() });
}

async function login(username, password, ip) {
  if (isLocked(ip))
    return { error: "Sai quá nhiều lần, vui lòng thử lại sau 5 phút." };
  const user = username ? await findUser(username, true) : null;
  if (!user || !passwordMatches(password, user.Pass)) {
    recordFailure(ip);
    return {
      error: "Sai tên đăng nhập hoặc mật khẩu, hoặc tài khoản đang bị khoá.",
    };
  }
  failures.delete(ip);
  return { token: createToken(user), username: user.UserName };
}

module.exports = {
  getSession,
  sessionCookie,
  clearCookie,
  login,
  SESSION_SECONDS: SESSION_MS / 1000,
};
