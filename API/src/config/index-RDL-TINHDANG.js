// Cấu hình ứng dụng xem camera. Có thể ghi đè bằng biến môi trường.
const path = require('path');
const { getDatabaseConfig } = require('./secrets');

const API_ROOT = path.resolve(__dirname, '../..');

module.exports = {
  port: Number(process.env.PORT) || 80,
  https: {
    port: Number(process.env.HTTPS_PORT) || 443,
    pfxPath:
      process.env.HTTPS_PFX_PATH ||
      path.join(process.env.APPDATA || API_ROOT, 'CameraViewer', 'cameraias.pfx'),
  },

  paths: {
    root: API_ROOT,
    // Thư mục giao diện web (APS) được phục vụ tĩnh bởi API
    web: process.env.WEB_ROOT || path.resolve(API_ROOT, '../APS'),
    sessionSecret: path.join(API_ROOT, '.session-secret'),
  },

  get db() {
    return getDatabaseConfig();
  },

  // Trang cài đặt camera (thêm/sửa/xoá dbo.SWSCamera): chỉ các nhóm GroupUser này được dùng
  setup: {
    adminGroups: (process.env.SETUP_GROUPS || 'GROUPADMIN').split(',').map((g) => g.trim().toUpperCase()),
  },

  auth: {
    sessionMs: 12 * 3600 * 1000, // thời hạn phiên đăng nhập
    userCacheMs: 60 * 1000, // kiểm tra lại tài khoản trong database sau mỗi 1 phút
    maxFails: 5, // số lần sai trước khi khoá IP
    lockMs: 5 * 60 * 1000,
  },

  // Đường dẫn RTSP (camera Hikvision/EZVIZ): 101 = luồng chính, 102 = luồng phụ
  rtsp: {
    main: process.env.RTSP_MAIN_PATH || '/Streaming/Channels/101',
    sub: process.env.RTSP_SUB_PATH || '/Streaming/Channels/102',
  },

  // Thông số chuyển mã sang JPEG cho trình duyệt
  stream: {
    sub: { fps: 10, width: 640, quality: 6 },
    main: { fps: 12, width: 1280, quality: 6 },
    idleStopMs: 5000, // dừng ffmpeg sau 5s khi không còn người xem
    restartDelayMs: 3000, // thử kết nối lại khi camera rớt
  },

  // Tên hiển thị cho các mã trong bảng SWSCamera
  labels: {
    viewType: { 1: 'Cổng vào', 2: 'Cổng ra' },
    camType: { 1: 'Nhận dạng biển số', 2: 'Camera', 3: 'Toàn cảnh' },
  },
};
