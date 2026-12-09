// Bắt buộc đăng nhập cho mọi đường dẫn, trừ trang đăng nhập và API đăng nhập/đăng xuất
const authService = require('../services/auth.service');

const PUBLIC_PATHS = new Set([
  '/login.html',
  '/css/style.css',
  '/favicon.ico',
  '/manifest.webmanifest', // trình duyệt tải manifest không kèm cookie
  '/api/login',
  '/api/logout',
]);

async function requireAuth(req, res, next) {
  if (PUBLIC_PATHS.has(req.path) || req.path.startsWith('/icons/')) return next();
  const session = await authService.getSession(req);
  if (session) {
    req.user = session;
    return next();
  }
  if (req.path.startsWith('/api/')) return res.status(401).json({ error: 'Chưa đăng nhập' });
  res.redirect('/login.html');
}

module.exports = { requireAuth };
