const express = require('express');
const swaggerUi = require('swagger-ui-express');
const config = require('./config');
const openapi = require('./docs/openapi');
const { requireAuth } = require('./middlewares/auth.middleware');
const authRoutes = require('./routes/auth.routes');
const cameraRoutes = require('./routes/camera.routes');
const setupRoutes = require('./routes/setup.routes');

function createApp() {
  const app = express();
  app.use(express.json());

  // Tài liệu API — xem không cần đăng nhập; gọi thử API vẫn phải đăng nhập
  app.get('/api-docs.json', (req, res) => res.json(openapi));
  app.use(
    '/api-docs',
    swaggerUi.serve,
    swaggerUi.setup(openapi, {
      customSiteTitle: 'Camera API',
      swaggerOptions: {
        tryItOutEnabled: true,
        persistAuthorization: true,
        // Hàm này chạy trong trình duyệt (swagger-ui-express nhúng nguyên mã nguồn):
        // đăng nhập thành công -> tự Authorize bằng token; đăng xuất -> bỏ Authorize.
        responseInterceptor: function (res) {
          try {
            var path = new URL(res.url, window.location.href).pathname;
            var actions = window.ui.authActions;
            if (path === '/api/login' && res.status === 200 && res.obj && res.obj.token) {
              // authorizeWithPersistOption: lưu lại để tải lại trang vẫn còn đăng nhập
              (actions.authorizeWithPersistOption || actions.authorize)({
                bearerAuth: { name: 'bearerAuth', schema: { type: 'http', scheme: 'bearer' }, value: res.obj.token },
              });
            } else if (path === '/api/logout') {
              (actions.logoutWithPersistOption || actions.logout)(['bearerAuth']);
            }
          } catch (e) {
            console.warn('Không tự Authorize được:', e);
          }
          return res;
        },
      },
    })
  );

  app.use(requireAuth);

  app.use('/api', authRoutes);
  app.use('/api/cameras', cameraRoutes);
  app.use('/api/setup', setupRoutes);
  app.use('/api', (req, res) => res.status(404).json({ error: 'Không có API này' }));

  // Giao diện web (thư mục APS)
  app.use(express.static(config.paths.web));

  return app;
}

module.exports = { createApp };
