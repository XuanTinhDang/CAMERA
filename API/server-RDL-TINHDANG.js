// Điểm khởi động API xem camera
const http = require('http');
const https = require('https');
const fs = require('fs');
const config = require('./src/config');
const { createApp } = require('./src/app');
const { attachStreamWs } = require('./src/ws/stream.ws');
const cameraService = require('./src/services/camera.service');
const streamService = require('./src/services/stream.service');

const app = createApp();
const server = http.createServer(app);
attachStreamWs(server);

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`\nCổng ${config.port} đang được dùng — thường là server camera đã chạy nền rồi.`);
    console.error(`  - Kiểm tra: mở http://localhost${config.port === 80 ? '' : ':' + config.port} trên trình duyệt.`);
    console.error('  - Muốn chạy tay để xem log: dừng server nền trước bằng');
    console.error('      powershell -ExecutionPolicy Bypass -File scripts\\service.ps1 -Action stop');
    console.error('  - Hoặc chạy cổng khác: set PORT=8091 && node server.js\n');
  } else if (err.code === 'EACCES') {
    console.error(`Không có quyền mở cổng ${config.port}. Chạy cổng khác: set PORT=8091 && node server.js`);
  } else {
    console.error(err);
  }
  process.exit(1);
});

if (fs.existsSync(config.https.pfxPath)) {
  const secureServer = https.createServer({ pfx: fs.readFileSync(config.https.pfxPath) }, app);
  attachStreamWs(secureServer);
  secureServer.on('error', (err) => {
    console.error(`Không khởi động được HTTPS trên cổng ${config.https.port}:`, err);
  });
  secureServer.listen(config.https.port, '0.0.0.0', () => {
    console.log(`Camera viewer HTTPS: https://cameraias.com${config.https.port === 443 ? '' : ':' + config.https.port}`);
  });
} else {
  console.log(`HTTPS chưa cấu hình. Tạo chứng chỉ bằng scripts\\setup-https.ps1 (${config.https.pfxPath}).`);
}

// Lắng nghe 0.0.0.0 để báo lỗi ngay nếu cổng IPv4 đã bị chương trình khác chiếm
server.listen(config.port, '0.0.0.0', () => {
  console.log(`Camera viewer: http://localhost:${config.port}`);
  console.log(`Giao diện web: ${config.paths.web}`);
  connectDatabase(1);
});

// SQL Server có thể khởi động chậm hơn server này (khi bật máy) — thử lại mỗi 10 giây
function connectDatabase(attempt) {
  cameraService
    .loadCameras(true)
    .then((l) => console.log(`Đã kết nối database, ${l.length} camera.`))
    .catch((err) => {
      console.error(`Chưa kết nối được database (lần ${attempt}): ${err.message} — thử lại sau 10 giây`);
      setTimeout(() => connectDatabase(attempt + 1), 10000);
    });
}

function shutdown() {
  streamService.closeAll();
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
