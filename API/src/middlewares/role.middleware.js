// Chỉ cho các nhóm trong config.setup.adminGroups dùng trang cài đặt camera
const config = require('../config');

function canSetup(user) {
  return !!user && config.setup.adminGroups.includes(String(user.group || '').toUpperCase());
}

function requireSetupRole(req, res, next) {
  if (canSetup(req.user)) return next();
  res.status(403).json({ error: 'Tài khoản của bạn không có quyền cài đặt camera.' });
}

module.exports = { canSetup, requireSetupRole };
