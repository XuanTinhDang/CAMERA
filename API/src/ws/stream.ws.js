// WebSocket: /ws/stream?id=<IdRow>&q=sub|main — gửi khung hình JPEG (nhị phân)
// và trạng thái {type:'status', state, message} (văn bản)
const { WebSocketServer } = require('ws');
const authService = require('../services/auth.service');
const streamService = require('../services/stream.service');

function sendError(ws, message) {
  ws.send(JSON.stringify({ type: 'status', state: 'error', message }));
  ws.close();
}

function attachStreamWs(server) {
  const wss = new WebSocketServer({ server, path: '/ws/stream' });
  // ws chuyển tiếp lỗi của HTTP server (vd. trùng cổng) sang wss; server.js đã xử lý nên bỏ qua ở đây,
  // nếu không Node sẽ crash vì "Unhandled 'error' event"
  wss.on('error', () => {});

  wss.on('connection', async (ws, req) => {
    const session = await authService.getSession(req);
    if (!session) return ws.close(4401, 'unauthorized');
    // Ngắt luồng khi phiên đăng nhập hết hạn
    const expireTimer = setTimeout(() => ws.close(4401, 'session expired'), session.exp - Date.now());
    ws.on('close', () => clearTimeout(expireTimer));

    const params = new URL(req.url, 'http://localhost').searchParams;
    const quality = params.get('q') === 'main' ? 'main' : 'sub';
    let stream;
    try {
      stream = await streamService.getStream(params.get('id'), quality);
    } catch (err) {
      return sendError(ws, err.message);
    }
    if (!stream) return sendError(ws, 'Không tìm thấy camera');
    if (ws.readyState !== 1) return;
    stream.addClient(ws);
    ws.on('close', () => stream.removeClient(ws));
    ws.on('error', () => stream.removeClient(ws));
  });

  return wss;
}

module.exports = { attachStreamWs };
