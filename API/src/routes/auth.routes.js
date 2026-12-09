// /api/login, /api/logout, /api/me
const express = require('express');
const authService = require('../services/auth.service');
const { canSetup } = require('../middlewares/role.middleware');

const router = express.Router();

router.post('/login', async (req, res) => {
  const { username, password } = req.body || {};
  const ip = req.socket.remoteAddress;
  let result;
  try {
    result = await authService.login(String(username || '').trim(), String(password || ''), ip);
  } catch (err) {
    console.error('Lỗi đăng nhập:', err.message);
    return res.status(500).json({ error: 'Không kết nối được database để kiểm tra tài khoản.' });
  }
  if (result.error) {
    console.warn(`Đăng nhập thất bại: "${username}" từ ${ip}`);
    return res.status(401).json({ error: result.error });
  }
  console.log(`Đăng nhập: ${result.username} từ ${ip}`);
  // token dùng cho header "Authorization: Bearer" (Swagger, Postman); trang web dùng cookie
  res.set('Set-Cookie', authService.sessionCookie(result.token)).json({
    ok: true,
    username: result.username,
    token: result.token,
    expiresIn: authService.SESSION_SECONDS,
  });
});

router.post('/logout', (req, res) => {
  res.set('Set-Cookie', authService.clearCookie()).json({ ok: true });
});

router.get('/me', (req, res) => {
  res.json({ username: req.user.username, group: req.user.group, canSetup: canSetup(req.user) });
});

module.exports = router;
