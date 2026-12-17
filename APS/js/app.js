'use strict';

const $ = (sel) => document.querySelector(sel);
const gridEl = $('#grid');
const treeEl = $('#tree');
const statusEl = $('#status');

const LAYOUTS = [1, 4, 9, 16, 24];
const MAX_CELLS = LAYOUTS[LAYOUTS.length - 1];

function layoutColumns(count) {
  return count === 24 ? 6 : Math.sqrt(count);
}

const state = {
  cameras: [],
  layout: 9, // Số ô của lưới hoặc 'list' (cuộn dọc)
  cells: [], // [{ camId, hd, player, el, onScreen }]
  selected: 0,
  maximized: null, // chỉ số ô đang phóng to
  camStatus: new Map(), // camId -> 'live' | 'error' | 'connecting'
};

// Thiết bị: điện thoại < 600px, máy tính bảng < 1024px, màn hình cảm ứng (không có chuột)
const mqPhone = matchMedia('(max-width: 599px)');
const mqCompact = matchMedia('(max-width: 1023px)');
const isTouch = matchMedia('(hover: none)').matches;

// ---------------------------------------------------------------------------
// Player: nhận khung hình JPEG qua WebSocket và hiển thị trong <img>
// ---------------------------------------------------------------------------
class Player {
  constructor(cell, camId, hd) {
    this.cell = cell;
    this.camId = camId;
    this.hd = hd;
    this.img = cell.el.querySelector('img');
    this.url = null;
    this.pending = null;
    this.loading = false;
    this.stopped = false;
    this.retry = 0;
    this.connect();
  }

  connect() {
    if (this.stopped) return;
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const q = this.hd ? 'main' : 'sub';
    const ws = new WebSocket(`${proto}://${location.host}/ws/stream?id=${encodeURIComponent(this.camId)}&q=${q}`);
    this.ws = ws;
    this.setState('connecting');
    ws.onmessage = (ev) => {
      if (typeof ev.data === 'string') {
        const msg = JSON.parse(ev.data);
        if (msg.type === 'status') this.setState(msg.state, msg.message);
        return;
      }
      this.retry = 0;
      this.pending = ev.data;
      if (!this.loading) this.showNext();
    };
    ws.onclose = (ev) => {
      if (this.stopped || this.ws !== ws) return;
      if (ev.code === 4401) return goLogin();
      this.setState('error', 'Mất kết nối tới máy chủ');
      const delay = Math.min(10000, 1000 * 2 ** this.retry++);
      this.reconnectTimer = setTimeout(() => this.connect(), delay);
    };
  }

  showNext() {
    const blob = this.pending;
    this.pending = null;
    if (!blob || this.stopped) return;
    this.loading = true;
    const url = URL.createObjectURL(new Blob([blob], { type: 'image/jpeg' }));
    this.img.onload = this.img.onerror = () => {
      if (this.url) URL.revokeObjectURL(this.url);
      this.url = url;
      this.loading = false;
      if (this.state !== 'live') this.setState('live');
      if (this.pending) this.showNext();
    };
    this.img.src = url;
  }

  setState(s, message) {
    this.state = s;
    renderCellState(this.cell, s, message);
    state.camStatus.set(this.camId, s);
    updateCardDot(this.camId);
  }

  stop() {
    this.stopped = true;
    clearTimeout(this.reconnectTimer);
    if (this.ws) {
      this.ws.onclose = null;
      this.ws.close();
    }
    this.img.onload = this.img.onerror = null;
    this.img.removeAttribute('src');
    if (this.url) URL.revokeObjectURL(this.url);
    this.url = null;
  }
}

// ---------------------------------------------------------------------------
// Lưới hiển thị
// ---------------------------------------------------------------------------
function camById(id) {
  return state.cameras.find((c) => String(c.id) === String(id));
}

function buildGrid() {
  gridEl.innerHTML = '';
  state.cells = [];
  for (let i = 0; i < MAX_CELLS; i++) {
    const el = document.createElement('div');
    el.className = 'cell';
    el.innerHTML = `
      <img alt="" draggable="false" />
      <div class="empty-num">${i + 1}</div>
      <div class="state"></div>
      <div class="label" hidden></div>
      <span class="badge-hd" hidden>HD</span>
      <div class="actions" hidden>
        <button data-act="max" title="Phóng to / thu nhỏ">&#x26F6;</button>
        <button data-act="hd" title="Chuyển chất lượng cao / thấp">HD</button>
        <button data-act="snap" title="Chụp ảnh">&#128247;</button>
        <button data-act="close" title="Đóng">&#10005;</button>
      </div>`;
    const cell = { el, camId: null, hd: false, player: null, index: i, onScreen: false };
    state.cells.push(cell);

    let lastTap = 0;
    el.addEventListener('click', (e) => {
      const act = e.target.closest('button')?.dataset.act;
      selectCell(i);
      if (act === 'max') return toggleMaximize(i);
      if (act === 'hd') return toggleHD(i);
      if (act === 'snap') return snapshot(i);
      if (act === 'close') return setCell(i, null);
      if (!state.cells[i].camId) return;
      // Danh sách (điện thoại): chạm 1 lần để xem lớn / thu nhỏ. Lưới cảm ứng: chạm 2 lần.
      if (state.layout === 'list') return toggleMaximize(i);
      if (isTouch) {
        const now = Date.now();
        if (now - lastTap < 350) {
          lastTap = 0;
          toggleMaximize(i);
        } else lastTap = now;
      }
    });
    el.addEventListener('dblclick', (e) => {
      if (isTouch || e.target.closest('button')) return;
      toggleMaximize(i);
    });
    el.addEventListener('dragover', (e) => {
      e.preventDefault();
      el.classList.add('drag-over');
    });
    el.addEventListener('dragleave', () => el.classList.remove('drag-over'));
    el.addEventListener('drop', (e) => {
      e.preventDefault();
      el.classList.remove('drag-over');
      const id = e.dataTransfer.getData('text/camera-id');
      if (id) {
        selectCell(i);
        setCell(i, id);
      }
    });
    gridEl.appendChild(el);
    screenObserver.observe(el);
  }
}

// Chế độ danh sách: chỉ phát camera đang hiện trên màn hình (tiết kiệm 3G/4G và pin)
const screenObserver = new IntersectionObserver(
  (entries) => {
    for (const entry of entries) {
      const cell = state.cells.find((c) => c.el === entry.target);
      if (!cell) continue;
      cell.onScreen = entry.isIntersecting;
      syncPlayer(cell);
    }
  },
  { root: gridEl, rootMargin: '150px 0px' }
);

function isList() {
  return state.layout === 'list' && state.maximized === null;
}

// Số ô đang dùng của bố cục hiện tại
function slotCount() {
  return state.layout === 'list' ? state.cells.length : state.layout;
}

function shouldPlay(cell) {
  if (!cell.camId || document.hidden || cell.el.style.display === 'none') return false;
  return !isList() || cell.onScreen;
}

// Bật / tắt luồng của ô cho đúng với trạng thái hiển thị
function syncPlayer(cell) {
  if (shouldPlay(cell)) {
    if (!cell.player) startPlayer(cell);
  } else if (cell.player) {
    stopPlayer(cell);
  }
}

function applyLayout() {
  const list = isList();
  gridEl.classList.toggle('list', list);
  document.body.classList.toggle('is-maximized', state.maximized !== null);
  if (list) {
    gridEl.style.gridTemplateColumns = '';
    gridEl.style.gridTemplateRows = '';
  } else {
    const count = state.maximized !== null ? 1 : state.layout;
    const cols = layoutColumns(count);
    const rows = count / cols;
    gridEl.style.gridTemplateColumns = `repeat(${cols}, minmax(0, 1fr))`;
    gridEl.style.gridTemplateRows = `repeat(${rows}, minmax(0, 1fr))`;
  }
  state.cells.forEach((cell, i) => {
    let visible;
    if (state.maximized !== null) visible = i === state.maximized;
    else if (list) visible = !!cell.camId; // danh sách: chỉ hiện ô có camera
    else visible = i < state.layout;
    cell.el.style.display = visible ? '' : 'none';
    syncPlayer(cell);
  });
  document.querySelectorAll('[data-layout]').forEach((b) => {
    b.classList.toggle('active', state.maximized === null && b.dataset.layout === String(state.layout));
  });
  $('#viewHint').textContent = viewHint();
  updateToolbar();
  markCardsInView();
}

function viewHint() {
  if (state.maximized !== null) return isTouch ? 'Chạm vào hình hoặc nút ⛶ để thu nhỏ' : 'Nhấp đúp hoặc Esc để thu nhỏ';
  if (state.layout === 'list') return isTouch ? 'Chạm vào camera để xem lớn' : 'Nhấp vào camera để xem lớn';
  return isTouch ? 'Chạm 2 lần để phóng to' : 'Nhấp đúp vào khung hình để phóng to · kéo camera từ danh sách vào ô';
}

function setLayout(n) {
  state.maximized = null;
  state.layout = n;
  if (n !== 'list' && state.selected >= n) selectCell(0);
  applyLayout();
}

function toggleMaximize(i) {
  const cell = state.cells[i];
  if (state.maximized === i) {
    state.maximized = null;
    // Quay về luồng phụ nếu HD được bật tự động khi phóng to
    if (cell.autoHD) {
      cell.autoHD = false;
      setHD(i, false);
    }
    applyLayout();
    // Danh sách: cuộn về đúng camera vừa xem
    if (state.layout === 'list') cell.el.scrollIntoView({ block: 'center' });
    return;
  }
  if (!cell.camId) return;
  state.maximized = i;
  if (!cell.hd) {
    cell.autoHD = true;
    setHD(i, true);
  }
  applyLayout();
}

function selectCell(i) {
  state.selected = i;
  state.cells.forEach((c, j) => c.el.classList.toggle('selected', j === i));
  updateToolbar();
}

function startPlayer(cell) {
  stopPlayer(cell);
  cell.player = new Player(cell, cell.camId, cell.hd);
}

function stopPlayer(cell) {
  if (cell.player) cell.player.stop();
  cell.player = null;
}

function setCell(i, camId) {
  const cell = state.cells[i];
  stopPlayer(cell);
  cell.camId = camId;
  cell.hd = false;
  cell.autoHD = false;
  const cam = camId ? camById(camId) : null;
  const label = cell.el.querySelector('.label');
  cell.el.querySelector('.empty-num').hidden = !!cam;
  cell.el.querySelector('.actions').hidden = !cam;
  cell.el.querySelector('.badge-hd').hidden = true;
  label.hidden = !cam;
  if (cam) {
    label.textContent = `${cam.name} · ${cam.camTypeName}`;
    label.title = cam.description;
  } else {
    renderCellState(cell, null);
    if (state.maximized === i) state.maximized = null;
  }
  // Danh sách hiện / ẩn ô theo việc có camera hay không nên cần tính lại bố cục
  if (!cam || state.layout === 'list') applyLayout();
  else syncPlayer(cell);
  markCardsInView();
  updateToolbar();
}

function setHD(i, hd) {
  const cell = state.cells[i];
  if (!cell.camId) return;
  cell.hd = hd;
  cell.el.querySelector('.badge-hd').hidden = !hd;
  stopPlayer(cell); // mở lại với chất lượng mới
  syncPlayer(cell);
  updateToolbar();
}

function toggleHD(i) {
  const cell = state.cells[i];
  cell.autoHD = false;
  setHD(i, !cell.hd);
}

function renderCellState(cell, s, message) {
  const box = cell.el.querySelector('.state');
  if (s === 'connecting' && !cell.player?.url) {
    box.innerHTML = '<div class="spinner"></div><span>Đang kết nối...</span>';
  } else if (s === 'error') {
    const cam = camById(cell.camId);
    box.innerHTML = `<span>&#9888; Không có tín hiệu</span><small></small><small class="raw"></small>`;
    const [hint, raw] = box.querySelectorAll('small');
    hint.textContent = cam ? `Không kết nối được tới ${cam.ip} — đang thử lại...` : 'Đang thử lại...';
    raw.textContent = message || '';
  } else {
    box.innerHTML = '';
  }
}

function snapshot(i) {
  const cell = state.cells[i];
  const url = cell.player?.url;
  if (!url) return setStatus('Ô này chưa có hình ảnh để chụp.');
  const cam = camById(cell.camId);
  const ts = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${cam ? cam.name : 'camera'}_${ts}.jpg`;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

// Bố cục mặc định theo thiết bị và số camera
function defaultLayout(n) {
  if (n <= 1) return 1;
  if (mqPhone.matches) return 'list';
  if (mqCompact.matches) return n <= 4 ? 4 : 'list';
  return LAYOUTS.find((l) => l >= n) ?? MAX_CELLS;
}

function showCameras(list, title) {
  state.maximized = null;
  state.layout = defaultLayout(list.length);
  state.cells.forEach((_, i) => setCell(i, list[i]?.id ?? null));
  $('#viewTitle').textContent = title;
  selectCell(0);
  applyLayout();
}

function updateToolbar() {
  const cell = state.cells[state.selected];
  const has = !!cell?.camId;
  $('#btnHD').disabled = !has;
  $('#btnSnap').disabled = !has;
  $('#btnHD').classList.toggle('active', has && cell.hd);
  const cam = has ? camById(cell.camId) : null;
  setStatus(cam ? `Ô ${state.selected + 1}: ${cam.name} — ${cam.description} (${cam.ip})` : `Ô ${state.selected + 1}: trống — chọn camera ở danh sách bên trái`);
}

function setStatus(text) {
  statusEl.textContent = text;
}

// ---------------------------------------------------------------------------
// Danh sách camera (thanh bên)
// ---------------------------------------------------------------------------
function cardHtml(cam) {
  return `
    <div class="cam-card" draggable="true" data-id="${cam.id}" title="${escapeHtml(cam.description)}&#10;${cam.ip}">
      <div class="thumb">
        <span class="tag ${cam.active ? '' : 'off'}">${escapeHtml(cam.camTypeName)}</span>
      </div>
      <div class="meta">
        <span class="name">${escapeHtml(cam.name)}</span>
        <span class="dot"></span>
      </div>
    </div>`;
}

function renderTree() {
  const groups = [{ key: 'all', title: 'Tất cả camera', list: state.cameras, open: true }];
  const byView = new Map();
  for (const c of state.cameras) {
    if (!byView.has(c.viewType)) byView.set(c.viewType, { title: c.viewTypeName, list: [] });
    byView.get(c.viewType).list.push(c);
  }
  for (const [k, g] of byView) groups.push({ key: 'v' + k, title: g.title, list: g.list, open: false });
  const byType = new Map();
  for (const c of state.cameras) {
    if (!byType.has(c.camType)) byType.set(c.camType, { title: c.camTypeName, list: [] });
    byType.get(c.camType).list.push(c);
  }
  for (const [k, g] of byType) groups.push({ key: 't' + k, title: g.title, list: g.list, open: false });

  treeEl.innerHTML = groups
    .map(
      (g) => `
      <div class="group ${g.open ? 'open' : ''}" data-key="${g.key}">
        <button class="group-head">
          <span class="caret"></span>
          <span>${escapeHtml(g.title)}</span>
          <span class="count">${g.list.length}</span>
          <span class="play-group" title="Xem cả nhóm">&#9654; Xem</span>
        </button>
        <div class="group-body">${g.list.map(cardHtml).join('')}</div>
      </div>`
    )
    .join('');

  treeEl.querySelectorAll('.group').forEach((groupEl, gi) => {
    const g = groups[gi];
    groupEl.querySelector('.group-head').addEventListener('click', (e) => {
      if (e.target.closest('.play-group')) {
        groupEl.classList.add('open');
        showCameras(g.list.filter((c) => c.active), g.title);
        closeDrawer();
      } else {
        groupEl.classList.toggle('open');
      }
    });
  });

  treeEl.querySelectorAll('.cam-card').forEach((card) => {
    const id = card.dataset.id;
    card.addEventListener('click', () => {
      if (state.layout === 'list') return showInList(id);
      setCell(state.selected, id);
      // chuyển sang ô trống kế tiếp
      const next = state.cells.findIndex((c, i) => i < state.layout && !c.camId);
      if (next !== -1) selectCell(next);
      closeDrawer();
    });
    card.addEventListener('dblclick', () => {
      const i = state.cells.findIndex((c) => String(c.camId) === id);
      if (i !== -1) toggleMaximize(i);
    });
    card.addEventListener('dragstart', (e) => e.dataTransfer.setData('text/camera-id', id));
  });

  loadThumbnails();
  markCardsInView();
  for (const c of state.cameras) updateCardDot(c.id);
}

function loadThumbnails() {
  for (const cam of state.cameras) {
    if (!cam.active) continue;
    const img = new Image();
    img.onload = () => {
      treeEl.querySelectorAll(`.cam-card[data-id="${cam.id}"] .thumb`).forEach((t) => {
        t.style.backgroundImage = `url("${img.src}")`;
      });
    };
    img.src = `/api/cameras/${cam.id}/snapshot.jpg?t=${Date.now()}`;
  }
}

// Danh sách: camera đã có thì cuộn tới, chưa có thì thêm vào cuối danh sách
function showInList(id) {
  let i = state.cells.findIndex((c) => String(c.camId) === String(id));
  if (i === -1) {
    i = state.cells.findIndex((c) => !c.camId);
    if (i === -1) i = state.selected; // danh sách đã đầy: thay ô đang chọn
    setCell(i, id);
  }
  if (state.maximized !== null && state.maximized !== i) toggleMaximize(state.maximized);
  selectCell(i);
  closeDrawer();
  requestAnimationFrame(() => state.cells[i].el.scrollIntoView({ behavior: 'smooth', block: 'center' }));
}

function markCardsInView() {
  if (!treeEl.firstChild) return;
  const inView = new Set(state.cells.slice(0, slotCount()).map((c) => String(c.camId)));
  treeEl.querySelectorAll('.cam-card').forEach((card) => {
    card.classList.toggle('in-view', inView.has(card.dataset.id));
  });
}

function updateCardDot(camId) {
  const s = state.camStatus.get(camId) || state.camStatus.get(String(camId));
  treeEl.querySelectorAll(`.cam-card[data-id="${camId}"] .dot`).forEach((d) => {
    d.className = 'dot' + (s === 'live' ? ' live' : s === 'error' ? ' error' : '');
  });
}

function applySearch() {
  const q = $('#search').value.trim().toLowerCase();
  treeEl.querySelectorAll('.cam-card').forEach((card) => {
    const cam = camById(card.dataset.id);
    const text = `${cam.name} ${cam.description} ${cam.ip}`.toLowerCase();
    card.classList.toggle('hidden', q !== '' && !text.includes(q));
  });
  if (q) treeEl.querySelectorAll('.group').forEach((g) => g.classList.add('open'));
}

function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}

async function loadCameras(refresh) {
  const errEl = $('#dbError');
  try {
    const res = await fetch('/api/cameras' + (refresh ? '?refresh=1' : ''));
    if (res.status === 401) return goLogin();
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || res.statusText);
    errEl.hidden = true;
    state.cameras = data;
    renderTree();
    return true;
  } catch (err) {
    errEl.textContent = err.message;
    errEl.hidden = false;
    return false;
  }
}

// ---------------------------------------------------------------------------
// Khởi tạo
// ---------------------------------------------------------------------------
function layoutIcon(n) {
  if (n === 'list') {
    return '<svg viewBox="0 0 16 16" width="16" height="16"><rect x="0" y="0" width="16" height="4.5" rx="0.8" fill="currentColor"/><rect x="0" y="5.75" width="16" height="4.5" rx="0.8" fill="currentColor"/><rect x="0" y="11.5" width="16" height="4.5" rx="0.8" fill="currentColor"/></svg>';
  }
  const cols = layoutColumns(n);
  const rows = n / cols;
  const gap = 1.5;
  const width = (16 - gap * (cols - 1)) / cols;
  const height = (16 - gap * (rows - 1)) / rows;
  let rects = '';
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++)
      rects += `<rect x="${c * (width + gap)}" y="${r * (height + gap)}" width="${width}" height="${height}" rx="0.8" fill="currentColor"/>`;
  return `<svg viewBox="0 0 16 16" width="16" height="16">${rects}</svg>`;
}

document.querySelectorAll('[data-layout]').forEach((b) => {
  const value = b.dataset.layout === 'list' ? 'list' : Number(b.dataset.layout);
  b.innerHTML = layoutIcon(value);
  b.addEventListener('click', () => setLayout(value));
});
$('#btnHD').addEventListener('click', () => toggleHD(state.selected));
$('#btnSnap').addEventListener('click', () => snapshot(state.selected));
$('#btnRefresh').addEventListener('click', () => {
  state.cells.forEach((c) => {
    stopPlayer(c);
    syncPlayer(c);
  });
  loadThumbnails();
});
$('#btnStop').addEventListener('click', () => {
  state.cells.forEach((_, i) => setCell(i, null));
  $('#viewTitle').textContent = 'Đã dừng xem';
});
// iPhone không hỗ trợ toàn màn hình cho phần tử trang -> ẩn nút, dùng phóng to ô thay thế
if (!document.fullscreenEnabled) $('#btnFull').hidden = true;
$('#btnFull').addEventListener('click', () => {
  if (document.fullscreenElement) document.exitFullscreen();
  else gridEl.requestFullscreen?.();
});

// Menu ngăn kéo (danh sách camera) và menu ⋮ trên điện thoại / máy tính bảng
function closeDrawer() {
  document.body.classList.remove('drawer-open');
}
$('#btnDrawer').addEventListener('click', () => document.body.classList.toggle('drawer-open'));
$('#drawerBackdrop').addEventListener('click', closeDrawer);
$('#btnMenu').addEventListener('click', (e) => {
  e.stopPropagation();
  document.body.classList.toggle('menu-open');
});
document.addEventListener('click', (e) => {
  if (!e.target.closest('#topMenu')) document.body.classList.remove('menu-open');
});
mqCompact.addEventListener('change', closeDrawer);
// Tải lại dữ liệu camera từ database và kết nối lại các ô đang xem
async function reloadFromDatabase() {
  const btn = $('#btnReload');
  btn.disabled = true;
  btn.textContent = 'Đang tải...';
  const ok = await loadCameras(true);
  btn.disabled = false;
  btn.textContent = 'Tải lại danh sách';
  if (!ok) return setStatus('Không tải được danh sách camera từ database.');

  let removed = 0;
  if (!state.cells.some((c) => c.camId)) {
    showCameras(state.cameras.filter((c) => c.active), 'Tất cả camera');
  } else {
    state.cells.forEach((cell, i) => {
      if (!cell.camId) return;
      const cam = camById(cell.camId);
      const hd = cell.hd;
      if (!cam || !cam.active) {
        setCell(i, null);
        removed++;
        return;
      }
      setCell(i, cam.id); // cập nhật tên + mở lại luồng
      if (hd) setHD(i, true);
    });
    applyLayout();
  }
  const time = new Date().toLocaleTimeString('vi-VN', { hour12: false });
  setStatus(
    `Đã tải lại ${state.cameras.length} camera từ database lúc ${time}.` +
      (removed ? ` Đã bỏ ${removed} camera bị xoá/tắt khỏi lưới.` : '')
  );
}
$('#btnReload').addEventListener('click', reloadFromDatabase);

function goLogin() {
  state.cells.forEach(stopPlayer);
  location.href = '/login.html';
  return false;
}
$('#btnLogout').addEventListener('click', async () => {
  await fetch('/api/logout', { method: 'POST' });
  goLogin();
});
fetch('/api/me')
  .then((r) => (r.ok ? r.json() : null))
  .then((me) => {
    if (!me) return;
    $('#userName').textContent = me.group ? `${me.username} (${me.group})` : me.username;
    $('#lnkSetup').hidden = !me.canSetup;
  });
$('#search').addEventListener('input', applySearch);

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    closeDrawer();
    document.body.classList.remove('menu-open');
  }
  if (e.target.tagName === 'INPUT') return;
  if (e.key === 'Escape' && state.maximized !== null && !document.fullscreenElement) toggleMaximize(state.maximized);
});

// Tạm dừng khi chuyển tab để không tốn băng thông
document.addEventListener('visibilitychange', () => state.cells.forEach(syncPlayer));

function tick() {
  $('#clock').textContent = new Date().toLocaleString('vi-VN', { hour12: false });
}
setInterval(tick, 1000);
tick();

buildGrid();
applyLayout();
selectCell(0);
loadCameras(false).then((ok) => {
  if (ok) showCameras(state.cameras.filter((c) => c.active), 'Tất cả camera');
});
