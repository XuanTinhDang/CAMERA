'use strict';

const $ = (sel) => document.querySelector(sel);
const form = $('#form');
const state = { cameras: [], options: null, editing: null, deleting: null };

function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}

function fmtDate(d) {
  return d ? new Date(d).toLocaleString('vi-VN', { hour12: false }) : '';
}

// Gọi API; 401 -> về trang đăng nhập. Trả về { ok, status, data }
async function api(method, url, body) {
  const res = await fetch(url, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 401) {
    location.href = '/login.html';
    throw new Error('Chưa đăng nhập');
  }
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, data };
}

function toast(text, isError) {
  const el = $('#toast');
  el.textContent = text;
  el.className = 'toast' + (isError ? ' toast-error' : '');
  el.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => (el.hidden = true), 3500);
}

// ---------------------------------------------------------------------------
// Danh sách
// ---------------------------------------------------------------------------
async function loadList() {
  const { ok, data } = await api('GET', '/api/setup/cameras');
  if (!ok) return toast(data.error || 'Không tải được danh sách', true);
  state.cameras = data;
  renderList();
}

function renderList() {
  const q = $('#search').value.trim().toLowerCase();
  const view = $('#filterView').value;
  const status = $('#filterStatus').value;
  const list = state.cameras.filter((c) => {
    if (view && String(c.viewType) !== view) return false;
    if (status && String(c.active ? 1 : 0) !== status) return false;
    if (q && !`${c.name} ${c.ip} ${c.description} ${c.code}`.toLowerCase().includes(q)) return false;
    return true;
  });
  $('#count').textContent = `${list.length} / ${state.cameras.length} camera`;
  $('#rows').innerHTML = list.length
    ? list
        .map(
          (c) => `
      <tr data-id="${c.id}" class="${c.active ? '' : 'row-off'}">
        <td class="num" data-label="Id">${c.code}</td>
        <td data-label="Tên camera"><b>${escapeHtml(c.name)}</b></td>
        <td class="mono" data-label="Địa chỉ">${escapeHtml(c.ip)}:${c.port}<br><small>${escapeHtml(c.username || '(không tài khoản)')}${c.hasPassword ? ' · ••••' : ''}</small></td>
        <td data-label="Loại">${escapeHtml(c.camTypeName)}</td>
        <td data-label="Vị trí">${escapeHtml(c.viewTypeName)}</td>
        <td data-label="Trạng thái"><span class="badge ${c.active ? 'badge-on' : 'badge-off'}">${c.active ? 'Hoạt động' : 'Đã tắt'}</span></td>
        <td class="desc" data-label="Mô tả">${escapeHtml(c.description)}</td>
        <td data-label="Sửa lần cuối"><small>${escapeHtml(c.editWho || '')}<br>${fmtDate(c.editDate)}</small></td>
        <td class="actions">
          <button class="btn btn-sm" data-act="test">Kiểm tra</button>
          <button class="btn btn-sm" data-act="edit">Sửa</button>
          <button class="btn btn-sm btn-danger-outline" data-act="delete">Xoá</button>
          <div class="row-test" hidden></div>
        </td>
      </tr>`
        )
        .join('')
    : `<tr><td colspan="9" class="empty">Không có camera nào${q || view || status ? ' khớp bộ lọc' : ''}.</td></tr>`;
}

async function testRow(tr, id) {
  const box = tr.querySelector('.row-test');
  const btn = tr.querySelector('[data-act="test"]');
  box.hidden = false;
  box.className = 'row-test';
  box.textContent = 'Đang kiểm tra...';
  btn.disabled = true;
  try {
    const { ok, data } = await api('POST', `/api/setup/cameras/${id}/test`);
    if (ok && data.ok) {
      box.className = 'row-test ok';
      box.innerHTML = `<img src="${data.image}" alt=""><span>OK · ${(data.ms / 1000).toFixed(1)}s</span>`;
    } else {
      box.className = 'row-test fail';
      box.textContent = data.error || 'Lỗi kiểm tra';
    }
  } finally {
    btn.disabled = false;
  }
}

$('#rows').addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-act]');
  if (!btn) return;
  const tr = btn.closest('tr');
  const cam = state.cameras.find((c) => String(c.id) === tr.dataset.id);
  if (!cam) return;
  if (btn.dataset.act === 'edit') openForm(cam);
  else if (btn.dataset.act === 'delete') openConfirm(cam);
  else if (btn.dataset.act === 'test') testRow(tr, cam.id);
});

// ---------------------------------------------------------------------------
// Form thêm / sửa
// ---------------------------------------------------------------------------
function fillSelect(sel, options, placeholder) {
  sel.innerHTML =
    (placeholder ? `<option value="">${placeholder}</option>` : '') +
    options.map((o) => `<option value="${o.value}">${o.value} - ${escapeHtml(o.label)}</option>`).join('');
}

function showFieldErrors(fields = {}) {
  form.querySelectorAll('.field-error').forEach((el) => {
    el.textContent = fields[el.dataset.for] || '';
    const input = form.elements[el.dataset.for];
    if (input) input.classList.toggle('invalid', !!fields[el.dataset.for]);
  });
}

function formData() {
  return {
    name: form.elements.name.value,
    description: form.elements.description.value,
    ip: form.elements.ip.value,
    port: form.elements.port.value,
    username: form.elements.username.value,
    password: form.elements.password.value,
    camType: form.elements.camType.value,
    viewType: form.elements.viewType.value,
    active: form.elements.active.checked,
  };
}

function openForm(cam) {
  state.editing = cam || null;
  form.reset();
  showFieldErrors();
  $('#formError').hidden = true;
  $('#testResult').textContent = '';
  $('#testResult').className = 'test-result';
  $('#testImg').hidden = true;
  $('#formTitle').textContent = cam ? `Sửa camera: ${cam.name}` : 'Thêm camera';
  if (cam) {
    form.elements.name.value = cam.name;
    form.elements.description.value = cam.description;
    form.elements.ip.value = cam.ip;
    form.elements.port.value = cam.port || 554;
    form.elements.username.value = cam.username;
    form.elements.password.value = '';
    form.elements.camType.value = cam.camType;
    form.elements.viewType.value = cam.viewType;
    form.elements.active.checked = cam.active;
    $('#pwHint').textContent = cam.hasPassword ? 'Để trống = giữ mật khẩu hiện tại' : 'Camera chưa có mật khẩu';
    $('#formMeta').textContent = `Id ${cam.code} · tạo bởi ${cam.addWho || '?'} ${fmtDate(cam.addDate)}`;
  } else {
    form.elements.camType.value = '';
    form.elements.viewType.value = '';
    $('#pwHint').textContent = '';
    $('#formMeta').textContent = 'Id được cấp tự động';
  }
  $('#modal').hidden = false;
  form.elements.name.focus();
}

$('#btnTest').addEventListener('click', async () => {
  const btn = $('#btnTest');
  const result = $('#testResult');
  const img = $('#testImg');
  btn.disabled = true;
  img.hidden = true;
  result.className = 'test-result';
  result.innerHTML = '<span class="spinner-sm"></span> Đang kết nối camera...';
  try {
    const body = { ...formData(), id: state.editing ? state.editing.id : undefined };
    const { ok, data } = await api('POST', '/api/setup/cameras/test', body);
    if (!ok) {
      showFieldErrors(data.fields);
      result.className = 'test-result fail';
      result.textContent = data.error || 'Lỗi kiểm tra';
    } else if (data.ok) {
      result.className = 'test-result ok';
      result.textContent = `Kết nối thành công (${(data.ms / 1000).toFixed(1)}s)`;
      img.src = data.image;
      img.hidden = false;
    } else {
      result.className = 'test-result fail';
      result.textContent = data.error;
    }
  } finally {
    btn.disabled = false;
  }
});

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = $('#btnSave');
  btn.disabled = true;
  $('#formError').hidden = true;
  try {
    const cam = state.editing;
    const { ok, data } = cam
      ? await api('PUT', `/api/setup/cameras/${cam.id}`, formData())
      : await api('POST', '/api/setup/cameras', formData());
    if (!ok) {
      showFieldErrors(data.fields);
      $('#formError').textContent = data.error || 'Lưu không thành công';
      $('#formError').hidden = false;
      return;
    }
    closeModals();
    toast(cam ? `Đã lưu "${data.name}"` : `Đã thêm "${data.name}" (Id ${data.code})`);
    await loadList();
  } finally {
    btn.disabled = false;
  }
});

// ---------------------------------------------------------------------------
// Xoá
// ---------------------------------------------------------------------------
function openConfirm(cam) {
  state.deleting = cam;
  $('#confirmText').innerHTML = `Xoá camera <b>${escapeHtml(cam.name)}</b> (Id ${cam.code}, ${escapeHtml(cam.ip)}) khỏi database?`;
  $('#confirmError').hidden = true;
  $('#confirm').hidden = false;
}

$('#btnConfirmDelete').addEventListener('click', async () => {
  const cam = state.deleting;
  const btn = $('#btnConfirmDelete');
  btn.disabled = true;
  try {
    const { ok, data } = await api('DELETE', `/api/setup/cameras/${cam.id}`);
    if (!ok) {
      $('#confirmError').textContent = data.error || 'Xoá không thành công';
      $('#confirmError').hidden = false;
      return;
    }
    closeModals();
    toast(`Đã xoá "${cam.name}"`);
    await loadList();
  } finally {
    btn.disabled = false;
  }
});

// ---------------------------------------------------------------------------
// Chung
// ---------------------------------------------------------------------------
function closeModals() {
  $('#modal').hidden = true;
  $('#confirm').hidden = true;
}
document.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', closeModals));
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeModals();
});

$('#btnAdd').addEventListener('click', () => openForm(null));
$('#btnRefresh').addEventListener('click', loadList);
$('#search').addEventListener('input', renderList);
$('#filterView').addEventListener('change', renderList);
$('#filterStatus').addEventListener('change', renderList);
$('#btnLogout').addEventListener('click', async () => {
  await fetch('/api/logout', { method: 'POST' });
  location.href = '/login.html';
});

(async function init() {
  const me = await api('GET', '/api/me');
  $('#userName').textContent = me.data.group ? `${me.data.username} (${me.data.group})` : me.data.username;
  if (!me.data.canSetup) {
    $('#denied').hidden = false;
    return;
  }
  const opt = await api('GET', '/api/setup/options');
  state.options = opt.data;
  fillSelect(form.elements.camType, opt.data.camTypes, '-- Chọn loại --');
  fillSelect(form.elements.viewType, opt.data.viewTypes, '-- Chọn vị trí --');
  fillSelect($('#filterView'), opt.data.viewTypes, 'Tất cả vị trí');
  $('#rtspHint').textContent = `Đường dẫn RTSP: ${opt.data.rtsp.sub} (luồng phụ) · ${opt.data.rtsp.main} (luồng chính)`;
  $('#panel').hidden = false;
  await loadList();
})();
