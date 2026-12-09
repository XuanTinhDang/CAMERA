// RTSP -> JPEG bằng ffmpeg. Mỗi camera + chất lượng chỉ chạy một tiến trình ffmpeg,
// dùng chung cho mọi người xem.
const { spawn } = require('child_process');
const net = require('net');
const ffmpegPath = require('ffmpeg-static');
const config = require('../config');
const cameraService = require('./camera.service');

const SOI = Buffer.from([0xff, 0xd8]);
const EOI = Buffer.from([0xff, 0xd9]);

function rtspUrl(cam, quality) {
  const auth = cam.Username
    ? `${encodeURIComponent(cam.Username)}:${encodeURIComponent(cam.Password || '')}@`
    : '';
  const p = quality === 'main' ? config.rtsp.main : config.rtsp.sub;
  return `rtsp://${auth}${cam.IpAddress}:${cam.Port || 554}${p}`;
}

function ffmpegArgs(url, opts, singleFrame) {
  const args = [
    '-hide_banner', '-loglevel', 'error',
    '-rtsp_transport', 'tcp',
    '-timeout', '5000000',
    // Không dùng '-fflags nobuffer': cờ này khiến khung P (xám) được xuất trước keyframe
    '-flags', 'low_delay',
  ];
  // Ảnh chụp: chỉ giải mã keyframe cho nhanh
  if (singleFrame) args.push('-skip_frame', 'nokey');
  args.push(
    '-i', url,
    '-an',
    // Bỏ các khung hình xám trước keyframe đầu tiên (HEVC chưa có khung tham chiếu)
    '-vf', `select='key+not(isnan(prev_selected_n))',scale='min(${opts.width},iw)':-2`,
    '-c:v', 'mjpeg', '-q:v', String(opts.quality),
  );
  if (singleFrame) args.push('-frames:v', '1', '-f', 'image2');
  else args.push('-r', String(opts.fps), '-f', 'image2pipe');
  args.push('pipe:1');
  return args;
}

const streams = new Map();

class CameraStream {
  constructor(key, cam, quality) {
    this.key = key;
    this.cam = cam;
    this.quality = quality;
    this.clients = new Set();
    this.proc = null;
    this.lastFrame = null;
    this.state = 'connecting';
    this.stopTimer = null;
    this.restartTimer = null;
    this.closed = false;
  }

  addClient(ws) {
    clearTimeout(this.stopTimer);
    this.clients.add(ws);
    ws.send(JSON.stringify({ type: 'status', state: this.state }));
    if (this.lastFrame) ws.send(this.lastFrame);
    if (!this.proc && !this.restartTimer) this.start();
  }

  removeClient(ws) {
    this.clients.delete(ws);
    if (this.clients.size === 0) {
      clearTimeout(this.stopTimer);
      this.stopTimer = setTimeout(() => this.close(), config.stream.idleStopMs);
    }
  }

  setState(state, message) {
    this.state = state;
    const msg = JSON.stringify({ type: 'status', state, message });
    for (const ws of this.clients) if (ws.readyState === 1) ws.send(msg);
  }

  start() {
    this.restartTimer = null;
    if (this.closed) return;
    this.setState('connecting');
    const opts = config.stream[this.quality];
    const proc = spawn(ffmpegPath, ffmpegArgs(rtspUrl(this.cam, this.quality), opts, false), {
      windowsHide: true,
    });
    this.proc = proc;

    let buf = Buffer.alloc(0);
    proc.stdout.on('data', (chunk) => {
      buf = buf.length ? Buffer.concat([buf, chunk]) : chunk;
      let start;
      let end;
      while ((start = buf.indexOf(SOI)) !== -1 && (end = buf.indexOf(EOI, start + 2)) !== -1) {
        this.onFrame(buf.subarray(start, end + 2));
        buf = buf.subarray(end + 2);
      }
      if (buf.length > 8 * 1024 * 1024) buf = Buffer.alloc(0);
    });

    let errText = '';
    proc.stderr.on('data', (d) => {
      errText = (errText + d.toString()).slice(-500);
    });

    proc.on('error', (err) => {
      errText = err.message;
    });

    proc.on('close', () => {
      if (this.proc !== proc) return;
      this.proc = null;
      if (this.closed) return;
      const message = errText.trim().split('\n').pop() || 'Mất kết nối camera';
      console.warn(`[${this.key}] ffmpeg dừng: ${message}`);
      this.setState('error', message);
      if (this.clients.size > 0) {
        this.restartTimer = setTimeout(() => this.start(), config.stream.restartDelayMs);
      }
    });
  }

  onFrame(frame) {
    this.lastFrame = Buffer.from(frame);
    this.lastFrameAt = Date.now();
    if (this.state !== 'live') this.setState('live');
    for (const ws of this.clients) {
      // Bỏ khung hình nếu client mạng chậm, tránh dồn trễ
      if (ws.readyState === 1 && ws.bufferedAmount < 1024 * 1024) ws.send(this.lastFrame);
    }
  }

  killProc() {
    clearTimeout(this.restartTimer);
    this.restartTimer = null;
    if (this.proc) {
      const proc = this.proc;
      this.proc = null; // để handler 'close' bỏ qua tiến trình cũ
      proc.kill('SIGKILL');
    }
  }

  // Kết nối lại ngay với thông tin camera hiện tại (this.cam)
  restart() {
    this.killProc();
    this.lastFrame = null;
    if (this.clients.size > 0) this.start();
  }

  // Dừng luồng và báo cho người xem
  terminate(message) {
    this.setState('error', message);
    for (const ws of this.clients) ws.close(4000, 'camera removed');
    this.close();
  }

  close() {
    this.closed = true;
    clearTimeout(this.stopTimer);
    this.killProc();
    if (streams.get(this.key) === this) streams.delete(this.key);
  }
}

async function getStream(id, quality) {
  const key = `${id}:${quality}`;
  let s = streams.get(key);
  if (s) return s;
  const cam = await cameraService.findCamera(id);
  if (!cam) return null;
  if (cam.Status !== 1) throw new Error('Camera đang tắt trong database');
  s = streams.get(key); // có thể đã được tạo trong lúc chờ database
  if (s) return s;
  s = new CameraStream(key, cam, quality);
  streams.set(key, s);
  return s;
}

function closeAll() {
  for (const s of [...streams.values()]) s.close();
}

// ---------------------------------------------------------------------------
// Ảnh chụp nhanh — ưu tiên khung hình mới nhất của luồng đang chạy
// ---------------------------------------------------------------------------
const SNAPSHOT_CACHE_MS = 30000;
const snapshotCache = new Map();

// Chuyển lỗi ffmpeg thành thông báo dễ hiểu
function explainFfmpegError(text) {
  const t = String(text || '');
  if (/401|Unauthorized/i.test(t)) return 'Sai tài khoản hoặc mật khẩu camera';
  if (/404|Not Found/i.test(t)) return 'Camera không có đường dẫn RTSP này (kiểm tra hãng camera / cấu hình RTSP)';
  if (/refused|-138|10061/i.test(t)) return 'Camera từ chối kết nối (sai cổng RTSP hoặc RTSP đang tắt)';
  if (/timed out|timeout|-110|10060/i.test(t)) return 'Hết thời gian chờ — camera không phản hồi';
  return t.trim().split('\n').pop() || 'Không lấy được ảnh từ camera';
}

function grabSnapshot(cam) {
  return new Promise((resolve, reject) => {
    const proc = spawn(ffmpegPath, ffmpegArgs(rtspUrl(cam, 'sub'), config.stream.sub, true), {
      windowsHide: true,
    });
    const chunks = [];
    let errText = '';
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      proc.kill('SIGKILL');
    }, 15000);
    proc.stdout.on('data', (d) => chunks.push(d));
    proc.stderr.on('data', (d) => {
      errText = (errText + d.toString()).slice(-1000);
    });
    proc.on('error', reject);
    proc.on('close', () => {
      clearTimeout(timer);
      const img = Buffer.concat(chunks);
      if (img.length > 0) resolve(img);
      else reject(new Error(timedOut ? 'Hết thời gian chờ — camera không gửi hình' : explainFfmpegError(errText)));
    });
  });
}

// Mở thử cổng TCP để báo lỗi nhanh khi sai IP / camera tắt
function checkTcp(host, port, timeoutMs = 3000) {
  return new Promise((resolve) => {
    const socket = net.connect({ host, port });
    const done = (ok) => {
      socket.destroy();
      resolve(ok);
    };
    socket.setTimeout(timeoutMs, () => done(false));
    socket.once('connect', () => done(true));
    socket.once('error', () => done(false));
  });
}

// Kiểm tra kết nối camera (dùng cho trang cài đặt). cam: { IpAddress, Port, Username, Password }
async function testConnection(cam) {
  const started = Date.now();
  const port = cam.Port || 554;
  if (!(await checkTcp(cam.IpAddress, port))) {
    return { ok: false, error: `Không kết nối được tới ${cam.IpAddress}:${port} (sai IP, camera tắt hoặc khác mạng)` };
  }
  try {
    const img = await grabSnapshot(cam);
    return { ok: true, ms: Date.now() - started, image: 'data:image/jpeg;base64,' + img.toString('base64') };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

// Trả về ảnh JPEG, hoặc null nếu không có camera
async function getSnapshot(id, fresh = false) {
  for (const q of ['main', 'sub']) {
    const s = streams.get(`${id}:${q}`);
    if (s && s.lastFrame && Date.now() - s.lastFrameAt < 5000) return s.lastFrame;
  }
  let cached = snapshotCache.get(String(id));
  if (!cached || Date.now() - cached.at > SNAPSHOT_CACHE_MS || fresh) {
    const cam = await cameraService.findCamera(id);
    if (!cam) return null;
    cached = { at: Date.now(), promise: grabSnapshot(cam) };
    snapshotCache.set(String(id), cached);
    cached.promise.catch(() => snapshotCache.delete(String(id)));
  }
  return cached.promise;
}

// ---------------------------------------------------------------------------
// Áp dữ liệu mới từ database cho các luồng đang chạy:
// đổi IP/cổng/tài khoản -> kết nối lại; camera bị xoá hoặc tắt -> dừng luồng.
// ---------------------------------------------------------------------------
function connectionKey(c) {
  return [c.IpAddress, c.Port, c.Username, c.Password].join('|');
}

cameraService.onCamerasReloaded((list) => {
  const byId = new Map(list.map((c) => [String(c.IdRow), c]));
  for (const s of [...streams.values()]) {
    const cam = byId.get(String(s.cam.IdRow));
    if (!cam || cam.Status !== 1) {
      s.terminate(cam ? 'Camera đã bị tắt trong database' : 'Camera đã bị xoá khỏi database');
      continue;
    }
    const changed = connectionKey(cam) !== connectionKey(s.cam);
    s.cam = cam;
    if (changed) {
      console.log(`[${s.key}] thông tin kết nối thay đổi, kết nối lại ${cam.IpAddress}`);
      s.restart();
    }
  }
  snapshotCache.clear();
});

module.exports = { getStream, getSnapshot, testConnection, closeAll };
